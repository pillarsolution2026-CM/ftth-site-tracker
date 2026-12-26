'use client';

import { useState } from 'react';
import {
  dataEditProblem,
  type DataEditProblem,
  type ElementDrawing,
  type DrawingState,
} from '@ftth/shared';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/form-controls';
import { Notice } from '@/shared/ui/notice';
import { useI18n } from '@/shared/i18n/locale-provider';
import { changedFields, type DataEdit } from '../model/element-ops';

export interface ElementChangeProps {
  state: DrawingState;
  element: ElementDrawing;
  /** A change of the element's data waits for review. */
  pending: boolean;
  /** The user may edit the As-Built (`asbuilt:write`). */
  canEdit: boolean;
  busy: boolean;
  onSend: (edit: DataEdit, note: string | null) => void;
}

/** Why a change is not offered: the same words as the server's refusals. */
function Why({ problem }: { problem: DataEditProblem }) {
  const { t } = useI18n();
  return (
    <p className="m-0 text-sm" data-change-problem={problem}>
      {t(`recording.rejection.${problem}`)}
    </p>
  );
}

/**
 * «تغيير على العنصر» (ADR-097): cancel or restore the element, turn a box into a رينج and back, and
 * change its number, type or new / existing. Nothing is deleted: every change goes to the review,
 * and what is not allowed says why before anything is sent. Moving and drawing stay on the phone.
 */
export function ElementChange({
  state,
  element,
  pending,
  canEdit,
  busy,
  onSend,
}: ElementChangeProps) {
  const { t } = useI18n();
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [note, setNote] = useState('');
  const [typed, setTyped] = useState({
    code: element.code ?? '',
    kind: element.kind ?? '',
    status: element.status,
  });
  const [nothing, setNothing] = useState(false);
  const cancelled = element.cancelled === 'yes';
  const isBoxOrRing = element.type === 'box' || element.type === 'ring';
  const convertTo = element.type === 'ring' ? 'box' : 'ring';
  const cancelProblem = dataEditProblem(state, element.id, { kind: 'cancel' });
  const convertProblem = isBoxOrRing
    ? dataEditProblem(state, element.id, { kind: 'convert', convertTo })
    : null;
  const send = (edit: DataEdit) => {
    onSend(edit, note);
    setConfirmCancel(false);
    setNote('');
  };

  if (!canEdit) return null;
  return (
    <details className="flex flex-col gap-2" data-element-change open={cancelled || undefined}>
      <summary className="cursor-pointer text-base font-semibold">
        {t('elementChange.title')}
      </summary>
      <div className="mt-2 flex flex-col gap-4">
        <p className="m-0 text-sm">{t('elementChange.hint')}</p>
        {pending ? (
          <Notice kind="info">
            <span data-change-pending>{t('elementChange.pending')}</span>
          </Notice>
        ) : null}
        {cancelled ? (
          <div className="flex flex-col gap-2">
            <Notice kind="warning">
              <span data-cancelled>{t('builtDrawing.badge.cancelled')}</span>
            </Notice>
            <div>
              <Button disabled={busy} onClick={() => send({ kind: 'restore' })}>
                {t('elementChange.restore')}
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-2" data-change="cancel">
              {confirmCancel ? (
                <>
                  <p className="m-0 font-semibold">{t('elementChange.cancelConfirm')}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button disabled={busy} onClick={() => send({ kind: 'cancel' })}>
                      {t('elementChange.send')}
                    </Button>
                    <Button variant="outline" onClick={() => setConfirmCancel(false)}>
                      {t('elementChange.keep')}
                    </Button>
                  </div>
                </>
              ) : (
                <div>
                  <Button
                    variant="outline"
                    disabled={busy || cancelProblem !== null}
                    onClick={() => setConfirmCancel(true)}
                  >
                    {t('elementChange.cancel')}
                  </Button>
                </div>
              )}
              {cancelProblem ? <Why problem={cancelProblem} /> : null}
            </div>
            {isBoxOrRing ? (
              <div className="flex flex-col gap-1" data-change="convert">
                <div>
                  <Button
                    variant="outline"
                    disabled={busy || convertProblem !== null}
                    onClick={() => send({ kind: 'convert', to: convertTo })}
                  >
                    {t(convertTo === 'ring' ? 'elementChange.toRing' : 'elementChange.toBox')}
                  </Button>
                </div>
                {convertTo === 'ring' ? (
                  <p className="m-0 text-sm">{t('elementChange.toRingHint')}</p>
                ) : null}
                {convertProblem ? <Why problem={convertProblem} /> : null}
              </div>
            ) : null}
            <form
              className="flex flex-col gap-2"
              aria-label={t('elementChange.data')}
              noValidate
              data-change="data"
              onSubmit={(event) => {
                event.preventDefault();
                const changes = changedFields(element, typed);
                setNothing(changes === null);
                if (changes) send({ kind: 'change', changes });
              }}
            >
              <h3 className="m-0 text-base font-semibold">{t('elementChange.data')}</h3>
              <Input
                id="element-change-code"
                label={t('elementChange.code')}
                dir="ltr"
                value={typed.code}
                onChange={(event) => setTyped({ ...typed, code: event.target.value })}
              />
              <Input
                id="element-change-kind"
                label={t('elementChange.kind')}
                dir="ltr"
                value={typed.kind}
                onChange={(event) => setTyped({ ...typed, kind: event.target.value })}
              />
              <fieldset className="m-0 flex flex-wrap gap-x-4 border-0 p-0">
                <legend className="mb-1 text-sm font-semibold">{t('elementChange.status')}</legend>
                {(['new', 'existing'] as const).map((status) => (
                  <label key={status} className="flex min-h-11 items-center gap-2">
                    <input
                      type="radio"
                      name="element-change-status"
                      checked={typed.status === status}
                      onChange={() => setTyped({ ...typed, status })}
                    />
                    {t(
                      status === 'new' ? 'elementChange.statusNew' : 'elementChange.statusExisting',
                    )}
                  </label>
                ))}
              </fieldset>
              {nothing ? (
                <p className="m-0 text-sm" role="status">
                  {t('elementChange.nothing')}
                </p>
              ) : null}
              <div>
                <Button type="submit" disabled={busy}>
                  {t('elementChange.send')}
                </Button>
              </div>
            </form>
          </>
        )}
        <Textarea
          id="element-change-note"
          label={t('elementChange.note')}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </div>
    </details>
  );
}
