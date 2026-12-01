'use client';

import type { MessageKey } from '@ftth/i18n';
import {
  renderMessage,
  type Message,
} from '@/features/installed-materials/model/installed-materials-model';
import { Button } from '@/shared/ui/button';
import { Ltr } from '@/shared/ui/ltr';
import { Notice } from '@/shared/ui/notice';
import { useI18n } from '@/shared/i18n/locale-provider';
import { formatDateTime } from '@/shared/lib/format';
import { useDiscardConfirm } from '../hooks/use-discard-confirm';
import type { OutboxEntry } from '../model/outbox';
import { lastErrorMessage, refusedMessage } from '../model/rejection';
import { discardKind, type DiscardKind } from '../model/submit-engine';

interface Props {
  entries: readonly OutboxEntry[];
  /** What the last run of an entry said (it did not finish). */
  notes: Readonly<Record<string, Message>>;
  busy: ReadonlySet<string>;
  /** A refused save can be opened for editing only into an empty form. */
  canOpenEdit: boolean;
  onRetry: (entry: OutboxEntry) => void;
  onDiscard: (entry: OutboxEntry) => void;
  onOpenEdit: (entry: OutboxEntry) => void;
}

const CONFIRM: Record<DiscardKind, MessageKey> = {
  plain: 'recording.outbox.discardConfirm',
  maybeReceived: 'recording.outbox.discardConfirmMaybe',
  photoGivenUp: 'recording.outbox.discardConfirmPhoto',
};

/**
 * The saves of this browser that did not finish: what, when, photos n/m. An unfinished one can be
 * retried; one the server refused is kept (its work and photos too) to open for editing or discard.
 */
export function OutboxPanel({
  entries,
  notes,
  busy,
  canOpenEdit,
  onRetry,
  onDiscard,
  onOpenEdit,
}: Props) {
  const { t, locale } = useI18n();
  const confirm = useDiscardConfirm();
  if (entries.length === 0) return null;
  return (
    <section
      aria-label={t('recording.outbox.title')}
      className="flex flex-col gap-2 rounded-md border border-(--color-border) p-3"
      data-outbox
    >
      <h2 className="m-0 text-lg font-semibold">{t('recording.outbox.title')}</h2>
      <p className="m-0 text-sm">{t('recording.outbox.hint')}</p>
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {entries.map((entry) => {
          const stored = entry.photos.filter((photo) => photo.stored).length;
          const refused = entry.refused;
          const note = refused
            ? refusedMessage(refused)
            : (notes[entry.id] ?? lastErrorMessage(entry.lastError));
          const what = entry.summary.elementLabel ?? t('field.update.groups.planning');
          const kind = discardKind(entry);
          return (
            <li key={entry.id} className="flex flex-col gap-2" data-outbox-entry={entry.id}>
              <span>
                <Ltr className="font-semibold">{what}</Ltr>
                {' · '}
                {t(`items.workTypes.${entry.summary.workType}`)}
                {' · '}
                {t('field.update.summaryLines', { count: entry.summary.lineCount })}
              </span>
              <span className="text-sm">
                {t('recording.outbox.when', { time: formatDateTime(entry.createdAt, locale) })}
                {' · '}
                {t('recording.outbox.photos', { stored, total: entry.photos.length })}
                {' · '}
                {refused
                  ? t('recording.outbox.refused')
                  : entry.applied
                    ? t('recording.outbox.applied')
                    : t('recording.outbox.notSent')}
              </span>
              {note ? (
                <Notice kind={refused ? 'error' : 'warning'}>
                  <span data-outbox-note data-outbox-refused={refused ? refused.code : undefined}>
                    {renderMessage(t, note)}
                  </span>
                </Notice>
              ) : null}
              {confirm.asking === entry.id && kind ? (
                <div className="flex flex-wrap items-center gap-2" role="group">
                  <span data-discard-confirm={kind}>{t(CONFIRM[kind])}</span>
                  <Button
                    onClick={() => {
                      confirm.cancel();
                      onDiscard(entry);
                    }}
                  >
                    {t('recording.outbox.discardYes')}
                  </Button>
                  <Button variant="outline" onClick={confirm.cancel}>
                    {t('common.cancel')}
                  </Button>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {refused ? (
                    <Button
                      disabled={!canOpenEdit || busy.has(entry.id)}
                      onClick={() => onOpenEdit(entry)}
                    >
                      {t('recording.outbox.openEdit')}
                    </Button>
                  ) : (
                    <Button disabled={busy.has(entry.id)} onClick={() => onRetry(entry)}>
                      {busy.has(entry.id)
                        ? t('recording.outbox.retrying')
                        : t('recording.outbox.retry')}
                    </Button>
                  )}
                  {kind ? (
                    <Button
                      variant="outline"
                      disabled={busy.has(entry.id)}
                      onClick={() => confirm.ask(entry.id)}
                    >
                      {t('recording.outbox.discard')}
                    </Button>
                  ) : null}
                </div>
              )}
              {refused && !canOpenEdit ? (
                <p className="m-0 text-sm">{t('recording.outbox.openEditHint')}</p>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
