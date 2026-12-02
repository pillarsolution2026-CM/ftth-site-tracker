'use client';

import { ltr } from '@ftth/i18n';
import { Card } from '@/shared/ui/card';
import { useI18n } from '@/shared/i18n/locale-provider';
import type { MobileAppDownload } from '@/shared/config/mobile-app';

const buttonClass =
  'inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md border border-(--color-brand) ' +
  'bg-transparent px-4 text-base font-semibold text-(--color-brand) ' +
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)';

/**
 * «تطبيق المشرف» on the login page (owner 2026-12-02, ADR-072): the Android app to download and
 * the web version (iPhone or any device), side by side; the supervisor chooses. Each part shows
 * only when it is configured; nothing is sent from this page.
 */
export function MobileAppDownloadCard({
  app,
  webAppPath = null,
}: {
  app: MobileAppDownload | null;
  webAppPath?: string | null;
}) {
  const { t } = useI18n();
  if (!app && !webAppPath) return null;
  return (
    <Card className="w-full max-w-md" aria-labelledby="mobile-app-title">
      <h2 id="mobile-app-title" className="mb-2 text-lg font-semibold">
        {t('auth.mobileApp.title')}
      </h2>
      <p className="m-0 mb-4 text-sm">{t('auth.mobileApp.body')}</p>
      <div className="flex flex-col gap-5">
        {app ? (
          <section aria-labelledby="mobile-app-android">
            <h3 id="mobile-app-android" className="mb-2 text-base font-semibold">
              {t('auth.mobileApp.androidTitle')}
            </h3>
            <a
              href={app.url}
              rel="noopener noreferrer"
              className={buttonClass}
              data-mobile-app-download
            >
              <span aria-hidden="true">⬇</span>
              {t('auth.mobileApp.download')}
            </a>
            <p className="m-0 mt-2 text-xs">
              {t('auth.mobileApp.version', { version: ltr(app.version) })}
            </p>
          </section>
        ) : null}
        {webAppPath ? (
          <section aria-labelledby="mobile-app-web">
            <h3 id="mobile-app-web" className="mb-2 text-base font-semibold">
              {t('auth.mobileApp.webTitle')}
            </h3>
            {/* A full page load: /field/ is the app itself, not a page of this site. */}
            <a href={webAppPath} className={buttonClass} data-mobile-app-web>
              <span aria-hidden="true">↗</span>
              {t('auth.mobileApp.openWeb')}
            </a>
            <p className="m-0 mt-2 text-xs">{t('auth.mobileApp.iosSteps')}</p>
            <p className="m-0 mt-1 text-xs">{t('auth.mobileApp.webSync')}</p>
          </section>
        ) : null}
      </div>
    </Card>
  );
}
