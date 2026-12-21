'use client';

import { useEffect, useRef, useState } from 'react';
import { useI18n } from '@/shared/i18n/locale-provider';
import { Button } from './button';

/**
 * Asks before what the user typed is dropped (owner trial 2026-12-21): «إلغاء» or another choice
 * that throws away typed values shows «حذف التعديلات» or «إلغاء» first. Nothing entered: the
 * action runs at once. The same wording as the phone.
 */
export function useDiscardGuard<Where extends string = string>() {
  const [pending, setPending] = useState<{ run: () => void; where: Where | null } | null>(null);
  return {
    asking: pending !== null,
    /** Which part of the page asked, so the question shows there. */
    where: pending?.where ?? null,
    /** Runs `action` now when nothing would be lost, or asks first. */
    guard: (dirty: boolean, action: () => void, where: Where | null = null) => {
      if (dirty) setPending({ run: action, where });
      else action();
    },
    /** «حذف التعديلات»: what was typed goes, and the action runs. */
    discard: () => {
      const run = pending?.run;
      setPending(null);
      run?.();
    },
    /** «إلغاء»: stay, with everything as it was typed. */
    keep: () => setPending(null),
  };
}

export type DiscardGuard = Pick<ReturnType<typeof useDiscardGuard>, 'asking' | 'discard' | 'keep'>;

/** Whether `value` differs from what it was when the form opened (anything typed since). */
export function useChanged(value: unknown): boolean {
  const [start] = useState(() => JSON.stringify(value));
  return JSON.stringify(value) !== start;
}

/**
 * The same for a form that opens and closes inside a part of the page that stays: what it held
 * when it opened is taken again each time `openedAs` changes (null or false: closed, never
 * changed).
 */
export function useEditedSince(value: unknown, openedAs: unknown): boolean {
  const [start, setStart] = useState(() => ({ key: openedAs, json: JSON.stringify(value) }));
  if (start.key !== openedAs) {
    setStart({ key: openedAs, json: JSON.stringify(value) });
    return false;
  }
  if (openedAs === null || openedAs === false || openedAs === undefined) return false;
  return JSON.stringify(value) !== start.json;
}

/**
 * The question, shown where the user pressed. «إلغاء» gets the focus, so Enter never drops
 * anything by accident, and Escape answers «إلغاء» too.
 */
export function DiscardConfirm({
  guard,
  text,
  id = 'discard',
}: {
  guard: DiscardGuard;
  /** What goes, when the place can say it better than the general sentence. */
  text?: string | undefined;
  id?: string;
}) {
  const { t } = useI18n();
  const keepRef = useRef<HTMLButtonElement>(null);
  const { asking, keep } = guard;
  useEffect(() => {
    if (asking) keepRef.current?.focus();
  }, [asking]);
  if (!asking) return null;
  return (
    <div
      role="alertdialog"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
      onKeyDown={(event) => {
        if (event.key === 'Escape') keep();
      }}
      className="flex flex-col gap-2 rounded-md border border-s-4 border-(--color-border) border-(--status-rejected) px-3 py-2 text-sm"
    >
      <p id={`${id}-title`} className="m-0 font-semibold text-(--status-rejected)">
        {t('common.discard.title')}
      </p>
      <p id={`${id}-text`} className="m-0">
        {text ?? t('common.discard.text')}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={guard.discard}>{t('common.discard.yes')}</Button>
        <Button ref={keepRef} variant="outline" onClick={keep}>
          {t('common.discard.no')}
        </Button>
      </div>
    </div>
  );
}
