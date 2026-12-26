'use client';

import { useEffect } from 'react';
import { Button } from '@/shared/ui/button';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { Notice } from '@/shared/ui/notice';
import { useI18n } from '@/shared/i18n/locale-provider';
import { useNumbering } from '../hooks/use-numbering';
import { NumbersTable } from './numbers-table';

/**
 * «ترقيم الأزبلت» (ADR-097): the As-Built numbers of the boxes and رينج of the certificate, per
 * site and cabinet. Editable on a draft; frozen once issued.
 */
export function CertificateNumbers({
  projectId,
  certificateId,
  version,
  draft,
  canWrite,
  siteName,
  onDirty,
}: {
  projectId: string;
  certificateId: string;
  version: number;
  draft: boolean;
  canWrite: boolean;
  siteName: (siteId: string) => string;
  /** Numbers typed and not saved: the issue would not have them. */
  onDirty?: (dirty: boolean) => void;
}) {
  const { t } = useI18n();
  const editable = draft && canWrite;
  const state = useNumbering(projectId, certificateId, version, editable);
  const title = t('certificates.numbers.title');
  const rows = state.rows;
  const dirty = editable && state.dirty;
  useEffect(() => {
    onDirty?.(dirty);
  }, [dirty, onDirty]);
  return (
    <section aria-label={title} className="flex flex-col gap-3" data-certificate-numbers>
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="m-0 text-sm">
        {draft ? t('certificates.numbers.hint') : t('certificates.numbers.frozen')}
      </p>
      {state.loading ? <p role="status">{t('certificates.numbers.loading')}</p> : null}
      {state.loadErrorCode ? <ErrorNotice code={state.loadErrorCode} /> : null}
      {!state.loading && !state.loadErrorCode && rows.rows.length === 0 ? (
        <p className="m-0">{t('certificates.numbers.empty')}</p>
      ) : null}
      {rows.swapped ? (
        <Notice kind="info">
          <p className="m-0" data-number-swapped>
            {t('certificates.numbers.swapped', { code: rows.swapped.code })}
          </p>
        </Notice>
      ) : null}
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
      {state.saved ? (
        <Notice kind="success">
          <p className="m-0" data-numbers-saved>
            {t('certificates.numbers.saved')}
          </p>
        </Notice>
      ) : null}
      {rows.rows.length > 0 ? (
        <NumbersTable
          rows={rows.rows}
          typed={rows.typed}
          editable={editable}
          siteName={siteName}
          onType={rows.type}
          onSettle={rows.settle}
        />
      ) : null}
      {editable && rows.rows.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          <Button disabled={!state.canSave} onClick={state.save}>
            {state.saving ? t('common.saving') : t('certificates.numbers.save')}
          </Button>
          <Button variant="outline" disabled={state.saving} onClick={rows.reset}>
            {t('certificates.numbers.reset')}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
