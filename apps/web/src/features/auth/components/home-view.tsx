'use client';

import Link from 'next/link';
import type { ErrorCode, MeResponse, Project } from '@ftth/shared';
import { useAdminProjects } from '@/features/admin/api/queries';
import { Button } from '@/shared/ui/button';
import { Card } from '@/shared/ui/card';
import { Icon } from '@/shared/ui/icon';
import { useI18n } from '@/shared/i18n/locale-provider';
import { useHomeSession } from '../hooks/use-home-session';
import type { SignOutConfirmState } from '../hooks/use-sign-out';
import { SignOutConfirm } from './sign-out-confirm';

interface HomeViewProps {
  me: MeResponse | null;
  loading: boolean;
  failureCode: ErrorCode | null;
  loggingOut: boolean;
  onLogout: () => void;
  /** Asked before signing out with unsent recordings (ADR-069). */
  signOutConfirm?: SignOutConfirmState;
  /** Platform admins: every project. Null for non-admins, or if it failed (memberships are shown). */
  allProjects: Project[] | null;
  allProjectsLoading: boolean;
}

const FOCUS =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)';

/** First letters of a name, for the round avatar. */
function initialsOf(name: string): string {
  return name
    .replace(/@.*/, '')
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

/** One row per project; an admin sees every project, with their own roles where they have any. */
function projectRows(me: MeResponse, allProjects: Project[] | null) {
  const roles = new Map<string, MeResponse['memberships'][number]['role'][]>();
  for (const membership of me.memberships) {
    roles.set(membership.projectId, [...(roles.get(membership.projectId) ?? []), membership.role]);
  }
  const projects = allProjects
    ? allProjects.map((project) => ({ id: project.id, name: project.name }))
    : [...new Map(me.memberships.map((m) => [m.projectId, m.projectName]))].map(([id, name]) => ({
        id,
        name,
      }));
  return projects.map((project) => ({ ...project, roles: roles.get(project.id) ?? [] }));
}

/** Presentational home: greeting, role per project (every project for admins), logout. */
export function HomeView({
  me,
  loading,
  failureCode,
  loggingOut,
  onLogout,
  signOutConfirm = null,
  allProjects,
  allProjectsLoading,
}: HomeViewProps) {
  const { t, locale } = useI18n();

  if (failureCode) {
    return (
      <p role="alert" className="flex items-center gap-2">
        <span aria-hidden="true">⚠</span>
        <span>{t(`errors.${failureCode}`)}</span>
      </p>
    );
  }
  if (loading || !me) return <p role="status">{t('common.loading')}</p>;
  const rows = projectRows(me, allProjects);

  return (
    <div className="flex w-full max-w-6xl flex-col gap-6">
      {signOutConfirm ? <SignOutConfirm {...signOutConfirm} /> : null}
      <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="flex min-w-0 items-center gap-4">
          <span
            aria-hidden="true"
            className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-(--color-brand) text-lg font-extrabold text-(--color-brandContrast)"
          >
            {initialsOf(me.displayName) || '•'}
          </span>
          <div className="min-w-0">
            <h1 className="m-0 truncate text-2xl font-extrabold">
              {t('auth.welcome', { name: me.displayName })}
            </h1>
            {me.isAdmin ? (
              <p className="m-0 mt-1 flex flex-wrap items-center gap-2 text-sm text-(--color-muted)">
                <span className="rounded-full bg-(--color-brandSoft) px-2.5 py-0.5 font-semibold text-(--color-brand)">
                  {t('roles.admin')}
                </span>
                <Link
                  href={`/${locale}/admin/projects`}
                  className={`inline-flex min-h-11 items-center gap-1 font-semibold ${FOCUS}`}
                >
                  <Icon name="settings" size={16} />
                  {t('admin.openAdmin')}
                </Link>
              </p>
            ) : null}
          </div>
        </div>
        <Button variant="outline" onClick={onLogout} disabled={loggingOut}>
          <Icon name="logout" size={18} />
          {t('common.logout')}
        </Button>
      </Card>

      <section aria-labelledby="home-projects" className="flex flex-col gap-3">
        <h2 id="home-projects" className="m-0 text-lg font-bold">
          {me.isAdmin ? t('admin.allProjects') : t('home.projects')}
        </h2>
        {allProjectsLoading ? (
          <p role="status">{t('common.loading')}</p>
        ) : rows.length === 0 ? (
          <Card>
            <p className="m-0 text-(--color-muted)">
              {me.isAdmin ? t('admin.noProjects') : t('home.noProjects')}
            </p>
          </Card>
        ) : (
          <ul className="m-0 grid list-none gap-4 p-0 sm:grid-cols-2 xl:grid-cols-3">
            {rows.map((project) => (
              <li
                key={project.id}
                className="group relative flex items-start gap-3 rounded-2xl border border-(--color-border) bg-(--color-surface) p-4 shadow-(--shadow-card) transition hover:-translate-y-0.5 hover:border-(--color-brand) hover:shadow-(--shadow-raised)"
              >
                <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-(--color-brandSoft) text-(--color-brand)">
                  <Icon name="map" />
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  {/* The whole card opens the project; the link keeps the project's name as its name. */}
                  <Link
                    href={`/${locale}/projects/${project.id}`}
                    className={`min-h-6 font-bold text-(--color-text) no-underline after:absolute after:inset-0 after:rounded-2xl ${FOCUS}`}
                  >
                    {project.name}
                  </Link>
                  {project.roles.length > 0 ? (
                    <span className="flex flex-wrap gap-1">
                      {project.roles.map((role) => (
                        <span
                          key={role}
                          className="rounded-full bg-(--color-surfaceAlt) px-2.5 py-0.5 text-xs font-semibold text-(--color-muted)"
                        >
                          {t(`roles.${role}`)}
                        </span>
                      ))}
                    </span>
                  ) : null}
                </div>
                <Icon
                  name="chevron"
                  className="mt-3 text-(--color-muted) transition group-hover:text-(--color-brand) rtl:rotate-180"
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** Container: wires the session hook into the view. */
export function Home() {
  const session = useHomeSession();
  const isAdmin = session.me?.isAdmin === true;
  const all = useAdminProjects(isAdmin);
  return (
    <HomeView
      {...session}
      allProjects={isAdmin ? (all.data?.items ?? null) : null}
      allProjectsLoading={isAdmin && all.isPending}
    />
  );
}
