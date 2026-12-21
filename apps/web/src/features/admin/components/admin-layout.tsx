'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { Notice } from '@/shared/ui/notice';
import { navItemClass } from '@/shared/ui/nav-item';
import { NavIcon, type NavIconName } from '@/shared/ui/nav-icon';
import { UnlinkedNavBadge } from '@/features/element-groups/components/unlinked-nav-badge';
import { MaterialsNavBadge } from '@/features/materials/components/materials-nav-badge';
import { useI18n } from '@/shared/i18n/locale-provider';
import { useAdminSession } from '../hooks/use-admin-session';
import { LoadingState } from '@/shared/ui/list-state';

/** Gate + navigation for the admin screens. Non-admins see a notice, never the screens. */
export function AdminLayout({ children }: { children: ReactNode }) {
  const { t, locale } = useI18n();
  const pathname = usePathname();
  const session = useAdminSession();

  if (session.state === 'error') {
    return <Notice kind="error">{t(`errors.${session.failureCode ?? 'INTERNAL'}`)}</Notice>;
  }
  if (session.state === 'loading') return <LoadingState />;
  if (session.state === 'forbidden') return <Notice kind="error">{t('admin.forbidden')}</Notice>;

  const items: {
    href: string;
    label: string;
    exact: boolean;
    icon: NavIconName;
    badge?: ReactNode;
  }[] = [
    { href: `/${locale}`, label: t('home.projects'), exact: true, icon: 'home' },
    {
      href: `/${locale}/admin/projects`,
      label: t('admin.projects'),
      exact: false,
      icon: 'projects',
    },
    {
      href: `/${locale}/admin/contracts`,
      label: t('admin.contracts.title'),
      exact: false,
      icon: 'contract',
    },
    {
      href: `/${locale}/admin/contractors`,
      label: t('contractors.title'),
      exact: false,
      icon: 'contractors',
    },
    {
      icon: 'elementGroups',
      href: `/${locale}/admin/element-groups`,
      label: t('elementGroups.title'),
      exact: false,
      badge: <UnlinkedNavBadge />,
    },
    {
      icon: 'materials',
      href: `/${locale}/admin/materials`,
      label: t('materials.title'),
      exact: false,
      badge: <MaterialsNavBadge />,
    },
    {
      href: `/${locale}/admin/users`,
      label: t('admin.users.title'),
      exact: false,
      icon: 'users',
    },
  ];
  return (
    <div className="flex w-full flex-col gap-4">
      <nav
        aria-label={t('admin.title')}
        className="rounded-2xl border border-(--color-border) bg-(--color-surface) p-2 shadow-(--shadow-card)"
      >
        <ul className="m-0 flex list-none flex-wrap gap-1 p-0">
          {items.map((item) => {
            const active = item.exact ? pathname === item.href : pathname.startsWith(item.href);
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={navItemClass(active)}
                >
                  <NavIcon name={item.icon} />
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
