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
import { EmptyList, LoadingState } from '@/shared/ui/list-state';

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

const ADMIN_LINK =
  'inline-flex min-h-11 items-center gap-2 rounded-lg border border-(--color-border) bg-(--color-surface) px-3 text-sm font-semibold text-(--color-link) transition-colors hover:border-(--color-link) hover:bg-(--color-brand)/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus) motion-reduce:transition-none';

/** Tile colours cycle so neighbouring projects are told apart at a glance (text never depends on them). */
const TILES = [
  'bg-(--color-brand)/12 text-(--color-link)',
  'bg-(--status-approved)/15 text-(--color-text)',
  'bg-(--color-accent)/20 text-(--color-text)',
  'bg-(--status-notStarted)/20 text-(--color-text)',
];

/** First letter of a name, for an avatar or tile. */
function initial(name: string): string {
  return Array.from(name.trim())[0]?.toUpperCase() ?? '?';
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
  if (loading || !me) return <LoadingState />;
  const rows = projectRows(me, allProjects);

  return (
    <Card className="w-full max-w-4xl p-0">
      {signOutConfirm ? <SignOutConfirm {...signOutConfirm} /> : null}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-(--color-border) p-5 sm:p-6">
        <div className="flex min-w-0 items-center gap-4">
          <span
            aria-hidden="true"
            className="inline-flex size-12 shrink-0 items-center justify-center rounded-full bg-(--color-accent) text-lg font-bold text-(--color-navy)"
          >
            {initial(me.displayName)}
          </span>
          <div className="min-w-0">
            <h1 className="text-2xl font-bold">{t('auth.welcome', { name: me.displayName })}</h1>
            {me.isAdmin ? (
              <span className="mt-1 inline-flex rounded-full bg-(--color-brand)/10 px-2.5 py-0.5 text-sm font-medium text-(--color-link)">
                {t('roles.admin')}
              </span>
            ) : null}
          </div>
        </div>
        <Button variant="outline" onClick={onLogout} disabled={loggingOut}>
          {t('common.logout')}
        </Button>
      </div>

      <div className="p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            {me.isAdmin ? t('admin.allProjects') : t('home.projects')}
            {!allProjectsLoading && rows.length > 0 ? (
              <bdi
                dir="ltr"
                className="rounded-full bg-(--color-surfaceMuted) px-2 py-0.5 text-sm font-medium text-(--color-textMuted) tabular-nums"
              >
                {rows.length}
              </bdi>
            ) : null}
          </h2>
          {me.isAdmin ? (
            <Link href={`/${locale}/admin/projects`} className={ADMIN_LINK}>
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="shrink-0"
              >
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
              </svg>
              {t('admin.openAdmin')}
            </Link>
          ) : null}
        </div>
        {allProjectsLoading ? (
          <LoadingState />
        ) : rows.length === 0 ? (
          <EmptyList>{me.isAdmin ? t('admin.noProjects') : t('home.noProjects')}</EmptyList>
        ) : (
          <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2">
            {rows.map((project, index) => (
              <li
                key={project.id}
                className="group relative flex min-h-20 items-center gap-3 rounded-xl border border-(--color-border) bg-(--color-surfaceMuted)/50 p-3 transition-[border-color,box-shadow,background-color] hover:border-(--color-link) hover:bg-(--color-surface) hover:shadow-(--shadow-card) motion-reduce:transition-none"
              >
                <span
                  aria-hidden="true"
                  className={`inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-lg font-bold ${TILES[index % TILES.length]}`}
                >
                  {initial(project.name)}
                </span>
                <div className="min-w-0 flex-1">
                  <Link
                    href={`/${locale}/projects/${project.id}`}
                    className="block font-semibold wrap-break-word text-(--color-text) after:absolute after:inset-0 after:rounded-xl after:content-[''] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-(--color-focus)"
                  >
                    {project.name}
                  </Link>
                  {project.roles.length > 0 ? (
                    <span className="mt-1 flex flex-wrap gap-1">
                      {project.roles.map((role) => (
                        <span
                          key={role}
                          className="rounded-full bg-(--color-brand)/10 px-2 py-0.5 text-xs font-medium text-(--color-link)"
                        >
                          {t(`roles.${role}`)}
                        </span>
                      ))}
                    </span>
                  ) : null}
                </div>
                <span
                  aria-hidden="true"
                  className="shrink-0 text-xl text-(--color-textMuted) transition-transform group-hover:text-(--color-link) motion-safe:group-hover:-translate-x-0.5 rtl:-scale-x-100 rtl:motion-safe:group-hover:translate-x-0.5"
                >
                  ›
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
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
