import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { LOCALES, directionOf, isLocale, translate } from '@ftth/i18n';
import { toCssVariables } from '@ftth/ui-tokens';
import { LanguageSwitcher } from '@/shared/i18n/language-switcher';
import { Providers } from '@/shared/i18n/providers';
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
          <header className="border-b-[3px] border-(--color-accent) bg-(--color-navy) text-[#e8edf3]">
            <div className="mx-auto flex max-w-screen-2xl flex-wrap items-center justify-between gap-2 px-4 py-2 sm:px-6">
              <span className="flex items-center gap-2.5 text-base font-bold sm:text-lg">
                <span
                  aria-hidden="true"
                  className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-(--color-accent) text-(--color-navy)"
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
              </span>
              <LanguageSwitcher />
            </div>
          </header>
          <main className="mx-auto max-w-screen-2xl p-4 sm:p-6">{children}</main>
        </Providers>
      </body>
    </html>
  );
}
