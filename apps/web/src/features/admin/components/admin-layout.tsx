'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { Notice } from '@/shared/ui/notice';
import { UnlinkedNavBadge } from '@/features/element-groups/components/unlinked-nav-badge';
import { MaterialsNavBadge } from '@/features/materials/components/materials-nav-badge';
import { useI18n } from '@/shared/i18n/locale-provider';
import { useAdminSession } from '../hooks/use-admin-session';

const LINK =
  'flex min-h-10 items-center gap-1.5 rounded-xl px-3.5 text-sm no-underline transition-colors whitespace-nowrap ' +
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus) ';

/** Gate + navigation for the admin screens. Non-admins see a notice, never the screens. */
export function AdminLayout({ children }: { children: ReactNode }) {
  const { t, locale } = useI18n();
  const pathname = usePathname();
  const session = useAdminSession();

  if (session.state === 'error') {
    return <Notice kind="error">{t(`errors.${session.failureCode ?? 'INTERNAL'}`)}</Notice>;
  }
  if (session.state === 'loading') return <p role="status">{t('common.loading')}</p>;
  if (session.state === 'forbidden') return <Notice kind="error">{t('admin.forbidden')}</Notice>;

  const items: { href: string; label: string; exact: boolean; badge?: ReactNode }[] = [
    { href: `/${locale}`, label: t('home.projects'), exact: true },
    { href: `/${locale}/admin/projects`, label: t('admin.projects'), exact: false },
    { href: `/${locale}/admin/contracts`, label: t('admin.contracts.title'), exact: false },
    { href: `/${locale}/admin/contractors`, label: t('contractors.title'), exact: false },
    {
      href: `/${locale}/admin/element-groups`,
      label: t('elementGroups.title'),
      exact: false,
      badge: <UnlinkedNavBadge />,
    },
    {
      href: `/${locale}/admin/materials`,
      label: t('materials.title'),
      exact: false,
      badge: <MaterialsNavBadge />,
    },
    { href: `/${locale}/admin/users`, label: t('admin.users.title'), exact: false },
  ];
  return (
    <div className="flex w-full flex-col gap-4">
      <nav
        aria-label={t('admin.title')}
        className="rounded-2xl border border-(--color-border) bg-(--color-surface) p-1.5 shadow-(--shadow-card)"
      >
        <ul className="m-0 flex list-none flex-wrap gap-1 p-0">
          {items.map((item) => {
            const active = item.exact ? pathname === item.href : pathname.startsWith(item.href);
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={
                    LINK +
                    (active
                      ? 'bg-(--color-brand) font-bold text-(--color-brandContrast) shadow-sm'
                      : 'text-(--color-text) hover:bg-(--color-surfaceAlt)')
                  }
                >
                  {item.label}
                  {item.badge}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      {children}
    </div>
  );
}
