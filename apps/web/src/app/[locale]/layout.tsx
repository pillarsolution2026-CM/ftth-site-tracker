import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { LOCALES, directionOf, isLocale, translate } from '@ftth/i18n';
import { toCssVariables } from '@ftth/ui-tokens';
import { LanguageSwitcher } from '@/shared/i18n/language-switcher';
import { Providers } from '@/shared/i18n/providers';
import '@fontsource/ibm-plex-sans-arabic/400.css';
import '@fontsource/ibm-plex-sans-arabic/500.css';
import '@fontsource/ibm-plex-sans-arabic/600.css';
import '@fontsource/ibm-plex-sans-arabic/700.css';
import '../globals.css';

export function generateStaticParams() {
  return LOCALES.map((locale) => ({ locale }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return isLocale(locale) ? { title: translate(locale, 'common.appName') } : {};
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();

  return (
    <html lang={locale} dir={directionOf(locale)}>
      <head>
        <style dangerouslySetInnerHTML={{ __html: toCssVariables() }} />
      </head>
      <body>
        <Providers locale={locale}>
          <header className="relative border-b-[3px] border-(--color-accent) bg-(--color-navy) bg-[radial-gradient(600px_120px_at_85%_0%,rgb(28_116_196/35%),transparent_70%)] text-[#e8edf3] shadow-[0_2px_12px_rgb(0_0_0/18%)] rtl:bg-[radial-gradient(600px_120px_at_15%_0%,rgb(28_116_196/35%),transparent_70%)]">
            <div className="mx-auto flex max-w-screen-2xl flex-wrap items-center justify-between gap-2 px-4 py-2.5 sm:px-6">
              {/* No prefetch: on the login page it would cache the signed-out redirect to /login. */}
              <Link
                href={`/${locale}`}
                prefetch={false}
                className="flex items-center gap-2.5 rounded-lg text-base font-bold text-inherit no-underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#ffd166] sm:text-lg"
              >
                <span
                  aria-hidden="true"
                  className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-[#ffd166] to-(--color-accent) text-(--color-navy) shadow-[0_0_0_3px_rgb(255_255_255/8%)]"
                >
                  <svg
                    viewBox="0 0 24 24"
                    width="20"
                    height="20"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M3 12h4l3-8 4 16 3-8h4" />
                  </svg>
                </span>
                {translate(locale, 'common.appName')}
              </Link>
              <LanguageSwitcher />
            </div>
          </header>
          <main className="mx-auto max-w-screen-2xl p-4 sm:p-6">{children}</main>
        </Providers>
      </body>
    </html>
  );
}
