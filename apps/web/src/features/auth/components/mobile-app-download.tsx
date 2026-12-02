'use client';

import { ltr } from '@ftth/i18n';
import { Card } from '@/shared/ui/card';
import { useI18n } from '@/shared/i18n/locale-provider';
import type { MobileAppDownload } from '@/shared/config/mobile-app';

/**
 * «تطبيق المشرف»: download the Android app from the login page (owner 2026-12-02). Shown only
 * when a build is configured; the link is a plain download, nothing is sent from this page.
 */
export function MobileAppDownloadCard({ app }: { app: MobileAppDownload | null }) {
  const { t } = useI18n();
  if (!app) return null;
  return (
    <Card className="w-full max-w-md" aria-labelledby="mobile-app-title">
      <h2 id="mobile-app-title" className="mb-2 text-lg font-semibold">
        {t('auth.mobileApp.title')}
      </h2>
      <p className="m-0 mb-4 text-sm">{t('auth.mobileApp.body')}</p>
      <a
        href={app.url}
        rel="noopener noreferrer"
        className={
          'inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md border border-(--color-brand) ' +
          'bg-transparent px-4 text-base font-semibold text-(--color-brand) ' +
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)'
        }
        data-mobile-app-download
      >
        <span aria-hidden="true">⬇</span>
        {t('auth.mobileApp.download')}
      </a>
      <p className="m-0 mt-2 text-xs">
        {t('auth.mobileApp.version', { version: ltr(app.version) })}
      </p>
    </Card>
  );
}
