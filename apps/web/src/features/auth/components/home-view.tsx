'use client';

import Link from 'next/link';
import type { ErrorCode, MeResponse, Project } from '@ftth/shared';
import { useAdminProjects } from '@/features/admin/api/queries';
import { Button } from '@/shared/ui/button';
import { Card } from '@/shared/ui/card';
import { useI18n } from '@/shared/i18n/locale-provider';
import { useHomeSession } from '../hooks/use-home-session';
import type { SignOutConfirmState } from '../hooks/use-sign-out';
import { SignOutConfirm } from './sign-out-confirm';
import { LoadingState } from '@/shared/ui/list-state';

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

const LINK =
  'flex min-h-11 items-center text-(--color-link) underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)';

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
  if (loading || !me) return <LoadingState />;
  const rows = projectRows(me, allProjects);

  return (
    <Card className="w-full max-w-2xl">
      {signOutConfirm ? <SignOutConfirm {...signOutConfirm} /> : null}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">{t('auth.welcome', { name: me.displayName })}</h1>
        <Button variant="outline" onClick={onLogout} disabled={loggingOut}>
          {t('common.logout')}
        </Button>
      </div>

      <h2 className="mt-6 mb-3 text-lg font-semibold">
        {me.isAdmin ? t('admin.allProjects') : t('home.projects')}
      </h2>
      {me.isAdmin ? (
        <div className="mb-2 flex flex-wrap items-center gap-3 text-sm">
          <span>{t('roles.admin')}</span>
          <Link href={`/${locale}/admin/projects`} className={LINK}>
            {t('admin.openAdmin')}
          </Link>
        </div>
      ) : null}
      {allProjectsLoading ? (
        <LoadingState />
      ) : rows.length === 0 ? (
        <p>{me.isAdmin ? t('admin.noProjects') : t('home.noProjects')}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {rows.map((project) => (
            <li
              key={project.id}
              className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border border-(--color-border) bg-(--color-surfaceMuted)/50 px-3 py-2 transition-colors hover:border-(--color-link) motion-reduce:transition-none"
            >
              <Link
                href={`/${locale}/projects/${project.id}`}
                className={`${LINK} gap-2 font-semibold no-underline hover:underline`}
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  width="18"
                  height="18"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="shrink-0"
                >
                  <path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" />
                  <circle cx="12" cy="9.5" r="2.5" />
                </svg>
                {project.name}
              </Link>
              <span className="flex flex-wrap gap-1">
                {project.roles.map((role) => (
                  <span
                    key={role}
                    className="rounded-full bg-(--color-brand)/10 px-2.5 py-0.5 text-sm font-medium text-(--color-link)"
                  >
                    {t(`roles.${role}`)}
                  </span>
                ))}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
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
