'use client';

import { useI18n } from '@/shared/i18n/locale-provider';

const FEATURES = [
  { key: 'auth.hero.features.orders', d: 'M9 4h6l1 2h3v15H5V6h3zM9 4v3h6V4M8.5 12h7M8.5 16h5' },
  { key: 'auth.hero.features.design', d: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4' },
  {
    key: 'auth.hero.features.field',
    d: 'M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21zM9.5 9.5l2 2 3.5-3.5',
  },
] as const;

/** The brand panel beside the sign-in form: what the system is for, in three lines. */
export function LoginHero() {
  const { t } = useI18n();
  return (
    <section
      aria-labelledby="login-hero-title"
      className="relative order-last overflow-hidden rounded-2xl bg-(--color-navy) p-6 lg:order-none text-[#e8edf3] shadow-(--shadow-card) sm:p-8"
    >
      {/* Fibre lines: decoration only. */}
      <svg
        aria-hidden="true"
        viewBox="0 0 400 300"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 size-full opacity-30"
      >
        <path
          d="M-20 240 C 120 180, 220 300, 420 150"
          fill="none"
          stroke="#1c74c4"
          strokeWidth="2"
        />
        <path
          d="M-20 200 C 140 130, 240 260, 420 100"
          fill="none"
          stroke="#ffb703"
          strokeWidth="1.5"
        />
        <path
          d="M-20 280 C 100 230, 260 320, 420 210"
          fill="none"
          stroke="#7cc4fa"
          strokeWidth="1"
        />
      </svg>
      <div className="relative flex flex-col gap-5">
        <span
          aria-hidden="true"
          className="inline-flex size-12 items-center justify-center rounded-2xl bg-linear-to-br from-[#ffd166] to-(--color-accent) text-(--color-navy)"
        >
          <svg
            viewBox="0 0 24 24"
            width="26"
            height="26"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M3 12h4l3-8 4 16 3-8h4" />
          </svg>
        </span>
        <div>
          <h2 id="login-hero-title" className="text-2xl leading-snug font-bold sm:text-3xl">
            {t('auth.hero.title')}
          </h2>
          <p className="mt-2 max-w-md text-[#b9c4d2]">{t('auth.hero.text')}</p>
        </div>
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {FEATURES.map((feature) => (
            <li key={feature.key} className="flex items-center gap-3 font-medium">
              <span
                aria-hidden="true"
                className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-white/10 text-(--color-accent) ring-1 ring-white/10"
              >
                <svg
                  viewBox="0 0 24 24"
                  width="18"
                  height="18"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d={feature.d} />
                </svg>
              </span>
              {t(feature.key)}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
