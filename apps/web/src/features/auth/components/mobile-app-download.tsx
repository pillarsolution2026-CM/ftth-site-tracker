'use client';

import { ltr } from '@ftth/i18n';
import { Card } from '@/shared/ui/card';
import { useI18n } from '@/shared/i18n/locale-provider';
import type { MobileAppDownload } from '@/shared/config/mobile-app';

const buttonClass =
  'inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-(--color-border) ' +
  'bg-(--color-surface) px-4 text-base font-semibold text-(--color-brand) no-underline transition-colors ' +
  'hover:border-(--color-brand) hover:bg-(--color-brandSoft) ' +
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
    <Card className="w-full max-w-md lg:max-w-none" aria-labelledby="mobile-app-title">
      <h2 id="mobile-app-title" className="mt-0 mb-2 text-lg font-bold">
        {t('auth.mobileApp.title')}
      </h2>
      <p className="m-0 mb-4 text-sm text-(--color-muted)">{t('auth.mobileApp.body')}</p>
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
        {app ? (
          <section
            aria-labelledby="mobile-app-android"
            className="rounded-xl border border-(--color-border) bg-(--color-surfaceAlt) p-4"
          >
            <h3 id="mobile-app-android" className="mt-0 mb-3 text-base font-bold">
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
          <section
            aria-labelledby="mobile-app-web"
            className="rounded-xl border border-(--color-border) bg-(--color-surfaceAlt) p-4"
          >
            <h3 id="mobile-app-web" className="mt-0 mb-3 text-base font-bold">
              {t('auth.mobileApp.webTitle')}
            </h3>
            {/* A full page load: /field/ is the app itself, not a page of this site. */}
            <a href={webAppPath} className={buttonClass} data-mobile-app-web>
              <span aria-hidden="true">↗</span>
              {t('auth.mobileApp.openWeb')}
            </a>
            <p className="m-0 mt-2 text-xs text-(--color-muted)">{t('auth.mobileApp.iosSteps')}</p>
            <p className="m-0 mt-1 text-xs text-(--color-muted)">{t('auth.mobileApp.webSync')}</p>
          </section>
        ) : null}
      </div>
    </Card>
  );
}
