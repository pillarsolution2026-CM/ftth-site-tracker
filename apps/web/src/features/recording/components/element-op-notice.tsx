'use client';

import { Button } from '@/shared/ui/button';
import { Notice } from '@/shared/ui/notice';
import { useI18n } from '@/shared/i18n/locale-provider';
import { renderMessage } from '@/features/installed-materials/model/installed-materials-model';
import type { ElementOpResult } from '../hooks/use-element-ops';

/** The answer to the last «خلص» or data change: sent, waiting for the connection, or refused. */
export function ElementOpNotice({
  result,
  sentKey,
  busy,
  onRetry,
}: {
  result: ElementOpResult | null;
  /** The word of a sent operation (it differs between a tick and a change). */
  sentKey: 'elementFinish.saved' | 'elementChange.sent';
  busy: boolean;
  onRetry: () => void;
}) {
  const { t } = useI18n();
  if (result === null) return null;
  if (result.kind === 'sent') {
    return (
      <Notice kind="success">
        <span data-element-op="sent">{t(sentKey)}</span>
      </Notice>
    );
  }
  return (
    <Notice kind={result.kind === 'waiting' ? 'warning' : 'error'}>
      <span data-element-op={result.kind}>{renderMessage(t, result.message)}</span>
      {result.kind === 'waiting' ? (
        <>
          {' '}
          <Button variant="outline" disabled={busy} onClick={onRetry}>
            {t('recording.outbox.retry')}
          </Button>
        </>
      ) : null}
    </Notice>
  );
}
