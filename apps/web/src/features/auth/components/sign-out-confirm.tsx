'use client';

import { useEffect, useRef, type KeyboardEvent } from 'react';
import { Button } from '@/shared/ui/button';
import { useI18n } from '@/shared/i18n/locale-provider';

interface SignOutConfirmProps {
  /** Recordings of this user that are not sent yet. */
  count: number;
  onStay: () => void;
  onAnyway: () => void;
}

/**
 * Asked before signing out with unsent recordings (ADR-069). A modal alert dialog: the focus goes
 * to the safe choice, Escape means «stay», Tab stays inside, and the focus returns to the button
 * that opened it.
 */
export function SignOutConfirm({ count, onStay, onAnyway }: SignOutConfirmProps) {
  const { t } = useI18n();
  const stayRef = useRef<HTMLButtonElement>(null);
  const anywayRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const opener = document.activeElement;
    stayRef.current?.focus();
    return () => {
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onStay();
      return;
    }
    if (event.key !== 'Tab') return;
    const first = anywayRef.current;
    const last = stayRef.current;
    // The visual order is «sign out anyway», then «stay»; wrap in both directions.
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onKeyDown={onKeyDown}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="sign-out-title"
        aria-describedby="sign-out-body"
        className="flex w-full max-w-md flex-col gap-3 rounded-lg border-2 border-(--status-inProgress) bg-(--color-surface) p-4 text-(--color-text)"
      >
        <h2 id="sign-out-title" className="text-lg font-semibold">
          <span aria-hidden="true">▲ </span>
          {t('auth.signOutConfirm.title')}
        </h2>
        <p id="sign-out-body">{t('auth.signOutConfirm.body', { count })}</p>
        <div className="flex flex-wrap gap-2">
          <Button ref={anywayRef} variant="outline" onClick={onAnyway}>
            {t('auth.signOutConfirm.anyway')}
          </Button>
          <Button ref={stayRef} onClick={onStay}>
            {t('auth.signOutConfirm.stay')}
          </Button>
        </div>
      </div>
    </div>
  );
}
