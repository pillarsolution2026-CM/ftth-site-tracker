'use client';

import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useI18n } from '@/shared/i18n/locale-provider';
import { loginPath } from '@/shared/i18n/paths';
import { forgetSessionData } from '../api/queries';

/**
 * A dead session (401): what was loaded for that user is dropped from the browser's cache
 * (ADR-069) and the visitor goes to the login page.
 */
export function useUnauthorizedRedirect(unauthorized: boolean): void {
  const { locale } = useI18n();
  const router = useRouter();
  const client = useQueryClient();
  // Clearing the cache resets the failed `me` query too, so the effect must not depend on it again.
  const started = useRef(false);
  useEffect(() => {
    if (!unauthorized || started.current) return;
    started.current = true;
    void forgetSessionData(client).then(() => router.replace(loginPath(locale)));
  }, [unauthorized, client, router, locale]);
}
