'use client';

import { useI18n } from '@/shared/i18n/locale-provider';
import { Icon, type IconName } from '@/shared/ui/icon';

const POINTS: {
  icon: IconName;
  key: 'auth.hero.point1' | 'auth.hero.point2' | 'auth.hero.point3';
}[] = [
  { icon: 'layers', key: 'auth.hero.point1' },
  { icon: 'pin', key: 'auth.hero.point2' },
  { icon: 'clipboard', key: 'auth.hero.point3' },
];

/** The welcome panel of the sign-in page: what the platform does, in three lines. */
export function LoginHero() {
  const { t } = useI18n();
  return (
    <section
      aria-labelledby="login-hero-title"
      className="relative overflow-hidden rounded-3xl bg-(--color-brand) p-8 text-(--color-brandContrast) shadow-(--shadow-raised) lg:min-h-[520px] lg:p-10"
    >
      {/* Soft route lines in the background: decoration only. */}
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute -end-16 -bottom-16 h-80 w-80 opacity-15"
        viewBox="0 0 200 200"
        fill="none"
        stroke="currentColor"
        strokeWidth="6"
        strokeLinecap="round"
      >
        <path d="M20 180 C 60 120, 80 140, 110 90 S 170 40, 190 20" />
        <path d="M10 120 C 50 100, 90 110, 120 60" strokeDasharray="10 12" />
        <circle cx="110" cy="90" r="10" />
        <circle cx="190" cy="20" r="10" />
      </svg>
      <div className="relative flex flex-col gap-6">
        <span className="flex size-14 items-center justify-center rounded-2xl bg-white/15">
          <Icon name="route" size={30} />
        </span>
        <div className="flex flex-col gap-2">
          <h2 id="login-hero-title" className="m-0 text-3xl font-extrabold lg:text-4xl">
            {t('common.appName')}
          </h2>
          <p className="m-0 text-lg opacity-90">{t('auth.hero.tagline')}</p>
        </div>
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {POINTS.map((point) => (
            <li key={point.key} className="flex items-center gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white/15">
                <Icon name={point.icon} />
              </span>
              <span className="font-semibold">{t(point.key)}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
