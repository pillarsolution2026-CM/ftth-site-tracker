import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { LOCALES, directionOf, isLocale, translate } from '@ftth/i18n';
import { toCssVariables } from '@ftth/ui-tokens';
import { LanguageSwitcher } from '@/shared/i18n/language-switcher';
import { Providers } from '@/shared/i18n/providers';
import { Icon } from '@/shared/ui/icon';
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
          <header className="sticky top-0 z-30 border-b border-(--color-border) bg-(--color-surface)/90 backdrop-blur">
            <div className="mx-auto flex w-full max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 md:px-6">
              {/* No prefetch: signed out, `/` redirects to sign-in, and a cached redirect would
                  send the user back there right after signing in. */}
              <Link
                href={`/${locale}`}
                prefetch={false}
                className="flex items-center gap-2.5 text-(--color-text) no-underline"
              >
                <span className="flex size-9 items-center justify-center rounded-xl bg-(--color-brand) text-(--color-brandContrast) shadow-sm">
                  <Icon name="route" size={20} />
                </span>
                <span className="text-base font-extrabold">
                  {translate(locale, 'common.appName')}
                </span>
              </Link>
              <LanguageSwitcher />
            </div>
          </header>
          <main className="mx-auto w-full max-w-[1440px] px-4 py-6 md:px-6">{children}</main>
        </Providers>
      </body>
    </html>
  );
}
