'use client';

import { useCallback, useState } from 'react';
import { useRouter } from 'next/navigation';
import { browserOutbox } from '@/features/recording/model/outbox';
import { useI18n } from '@/shared/i18n/locale-provider';
import { loginPath } from '@/shared/i18n/paths';
import { useLogoutMutation, useMeQuery } from '../api/queries';

/** How many recordings of this user wait in this browser (0 when it cannot be read). */
async function unsentCount(userId: string): Promise<number> {
  try {
    const outbox = browserOutbox();
    return outbox ? (await outbox.listForUser(userId)).length : 0;
  } catch {
    // A browser that cannot read its own storage must still be able to sign out.
    return 0;
  }
}

/**
 * Signing out (ADR-069). When this user has recordings that are not sent yet, the browser keeps
 * them (they are not removed), and the person is asked before leaving. Nothing is ever deleted
 * here: «sign out anyway» only ends the session.
 */
export function useSignOut() {
  const { locale } = useI18n();
  const router = useRouter();
  const me = useMeQuery();
  const logout = useLogoutMutation();
  const [count, setCount] = useState<number | null>(null);

  const finish = useCallback(() => {
    setCount(null);
    logout.mutate(undefined, { onSettled: () => router.replace(loginPath(locale)) });
  }, [logout, router, locale]);

  const request = useCallback(async () => {
    const userId = me.data?.id;
    const unsent = userId ? await unsentCount(userId) : 0;
    if (unsent > 0) setCount(unsent);
    else finish();
  }, [me.data?.id, finish]);

  return {
    ready: me.data !== undefined,
    request,
    loggingOut: logout.isPending,
    /** Set while the person is asked; null otherwise. */
    confirm: count === null ? null : { count, onStay: () => setCount(null), onAnyway: finish },
  };
}

export type SignOutConfirmState = ReturnType<typeof useSignOut>['confirm'];
