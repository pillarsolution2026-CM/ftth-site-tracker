'use client';

import { useMeQuery } from '../api/queries';
import { SessionApiError } from '../api/session-client';
import { useSignOut } from './use-sign-out';
import { useUnauthorizedRedirect } from './use-unauthorized-redirect';

/** Loads the signed-in user, sends visitors with a dead session to the login page, handles logout. */
export function useHomeSession() {
  const me = useMeQuery();
  const signOut = useSignOut();

  const unauthorized = me.error instanceof SessionApiError && me.error.status === 401;
  useUnauthorizedRedirect(unauthorized);

  const failureCode = me.error instanceof SessionApiError && !unauthorized ? me.error.code : null;

  return {
    me: me.data ?? null,
    loading: me.isPending || unauthorized,
    failureCode: me.error && !unauthorized ? (failureCode ?? 'INTERNAL') : null,
    loggingOut: signOut.loggingOut,
    onLogout: signOut.request,
    signOutConfirm: signOut.confirm,
  };
}
