'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { ErrorCode, MeResponse, Project, Role } from '@ftth/shared';
import { useAdminProjects } from '@/features/admin/api/queries';
import { readRecentProjects } from '@/features/projects/model/recent-projects';
import { Button } from '@/shared/ui/button';
import { Select } from '@/shared/ui/form-controls';
import { Input } from '@/shared/ui/input';
import { PANEL } from '@/shared/ui/page-intro';
import { Pagination, pageCount } from '@/shared/ui/pagination';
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
  /** Ids this browser opened last, newest first; only ids in the user's own list are shown. */
  recentIds?: string[];
}

/** Projects per page: four rows of three on a wide screen. */
export const HOME_PAGE_SIZE = 12;
/** Search and client filter appear once the list is longer than this. */
export const HOME_TOOLS_FROM = 6;

const ADMIN_LINK =
  'inline-flex min-h-11 items-center gap-2 rounded-lg border border-white/25 bg-white/8 px-3 text-sm font-semibold text-white transition-colors hover:border-white/60 hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ffd166] motion-reduce:transition-none';

/** Tile colours cycle so neighbouring projects are told apart at a glance (text never depends on them). */
const TILES = [
  'bg-(--color-brand)/12 text-(--color-link)',
  'bg-(--status-approved)/15 text-(--color-text)',
  'bg-(--color-accent)/20 text-(--color-text)',
  'bg-(--status-notStarted)/20 text-(--color-text)',
];

interface ProjectRow {
  id: string;
  name: string;
  client: string | null;
  roles: Role[];
}

/** First letter of a name, for an avatar or tile. */
function initial(name: string): string {
  return Array.from(name.trim())[0]?.toUpperCase() ?? '?';
}

/** Case-, hamza- and taa-marbuta-insensitive form, so «احمد» finds «أحمد». */
export function searchForm(text: string): string {
  return text
    .toLocaleLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

/** One row per project; an admin sees every project, with their own roles where they have any. */
function projectRows(me: MeResponse, allProjects: Project[] | null): ProjectRow[] {
  const roles = new Map<string, Role[]>();
  for (const membership of me.memberships) {
    roles.set(membership.projectId, [...(roles.get(membership.projectId) ?? []), membership.role]);
  }
  const projects = allProjects
    ? allProjects.map((project) => ({
        id: project.id,
        name: project.name,
        client: project.client || null,
      }))
    : [...new Map(me.memberships.map((m) => [m.projectId, m.projectName]))].map(([id, name]) => ({
        id,
        name,
        client: null,
      }));
  return projects.map((project) => ({ ...project, roles: roles.get(project.id) ?? [] }));
}

function GearIcon() {
  return (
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
  );
}

/** A whole-card link to one project: tile, name, client and the user's roles there. */
function ProjectCard({ project, tile }: { project: ProjectRow; tile: string }) {
  const { t, locale } = useI18n();
  return (
    <li className="group relative flex min-h-20 items-center gap-3 rounded-xl border border-(--color-border) bg-(--color-surfaceMuted)/50 p-3 transition-[border-color,box-shadow,background-color,transform] hover:border-(--color-link) hover:bg-(--color-surface) hover:shadow-(--shadow-card) motion-safe:hover:-translate-y-px motion-reduce:transition-none">
      <span
        aria-hidden="true"
        className={`inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-lg font-bold ${tile}`}
      >
        {initial(project.name)}
      </span>
      <div className="min-w-0 flex-1">
        <Link
          href={`/${locale}/projects/${project.id}`}
          className="line-clamp-2 font-semibold wrap-break-word text-(--color-text) after:absolute after:inset-0 after:rounded-xl after:content-[''] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-(--color-focus)"
        >
          {project.name}
        </Link>
        {project.client ? (
          <span className="mt-0.5 block truncate text-sm text-(--color-textMuted)">
            {project.client}
          </span>
        ) : null}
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
  );
}

/**
 * Presentational home, built for many projects: a greeting band with counts, the projects opened
 * last, then every project with search, a client filter and pages of twelve.
 */
export function HomeView({
  me,
  loading,
  failureCode,
  loggingOut,
  onLogout,
  signOutConfirm = null,
  allProjects,
  allProjectsLoading,
  recentIds = [],
}: HomeViewProps) {
  const { t, locale } = useI18n();
  const [query, setQuery] = useState('');
  const [client, setClient] = useState('');
  const [page, setPage] = useState(1);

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
  const tileOf = new Map(rows.map((row, index) => [row.id, TILES[index % TILES.length] ?? '']));
  const clients = [...new Set(rows.map((row) => row.client).filter((c): c is string => !!c))].sort(
    (a, b) => a.localeCompare(b, locale),
  );
  const needle = searchForm(query);
  const filtered = rows.filter(
    (row) =>
      (!client || row.client === client) &&
      (!needle || searchForm(`${row.name} ${row.client ?? ''}`).includes(needle)),
  );
  const current = Math.min(page, pageCount(filtered.length, HOME_PAGE_SIZE));
  const visible = filtered.slice((current - 1) * HOME_PAGE_SIZE, current * HOME_PAGE_SIZE);
  const byId = new Map(rows.map((row) => [row.id, row]));
  const recent =
    rows.length > HOME_TOOLS_FROM
      ? recentIds.map((id) => byId.get(id)).filter((row): row is ProjectRow => !!row)
      : [];
  const showTools = rows.length > HOME_TOOLS_FROM;
  const filtering = needle !== '' || client !== '';

  return (
    <div className="flex w-full max-w-6xl flex-col gap-5">
      {signOutConfirm ? <SignOutConfirm {...signOutConfirm} /> : null}
      <section className="relative overflow-hidden rounded-2xl bg-(--color-navy) bg-[radial-gradient(520px_220px_at_90%_0%,rgb(28_116_196/45%),transparent_70%)] p-5 text-[#e8edf3] shadow-(--shadow-card) sm:p-7 rtl:bg-[radial-gradient(520px_220px_at_10%_0%,rgb(28_116_196/45%),transparent_70%)]">
        <svg
          aria-hidden="true"
          viewBox="0 0 600 160"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-24 w-full opacity-40"
          fill="none"
        >
          <path d="M0 120 C150 60 300 150 600 70" stroke="#f5b301" strokeOpacity=".5" />
          <path d="M0 140 C180 90 340 160 600 105" stroke="#1c74c4" strokeOpacity=".7" />
        </svg>
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-4">
            <span
              aria-hidden="true"
              className="inline-flex size-14 shrink-0 items-center justify-center rounded-2xl bg-linear-to-br from-[#ffd166] to-(--color-accent) text-xl font-bold text-(--color-navy) shadow-[0_0_0_4px_rgb(255_255_255/8%)]"
            >
              {initial(me.displayName)}
            </span>
            <div className="min-w-0">
              <h1 className="text-2xl font-bold text-white sm:text-3xl">
                {t('auth.welcome', { name: me.displayName })}
              </h1>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                {me.isAdmin ? (
                  <span className="rounded-full bg-(--color-accent) px-2.5 py-0.5 font-semibold text-(--color-navy)">
                    {t('roles.admin')}
                  </span>
                ) : null}
                {!allProjectsLoading ? (
                  <span className="rounded-full bg-white/10 px-2.5 py-0.5 font-medium">
                    {t('home.projectsStat', { count: rows.length })}
                  </span>
                ) : null}
                {clients.length > 0 ? (
                  <span className="rounded-full bg-white/10 px-2.5 py-0.5 font-medium">
                    {t('home.clients', { count: clients.length })}
                  </span>
                ) : null}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {me.isAdmin ? (
              <Link href={`/${locale}/admin/projects`} className={ADMIN_LINK}>
                <GearIcon />
                {t('admin.openAdmin')}
              </Link>
            ) : null}
            <Button
              variant="outline"
              className="border-white/25 bg-transparent text-white hover:border-white/60 hover:bg-white/10"
              onClick={onLogout}
              disabled={loggingOut}
            >
              {t('common.logout')}
            </Button>
          </div>
        </div>
      </section>

      {recent.length > 0 ? (
        <section aria-labelledby="home-recent-title">
          <h2 id="home-recent-title" className="mb-3 text-base font-semibold">
            {t('home.recent')}
          </h2>
          <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 lg:grid-cols-4">
            {recent.map((project) => (
              <ProjectCard key={project.id} project={project} tile={tileOf.get(project.id) ?? ''} />
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="home-projects-title" className={`${PANEL} p-5 sm:p-6`}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 id="home-projects-title" className="flex items-center gap-2 text-lg font-semibold">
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
          {showTools && filtering ? (
            <span aria-live="polite" className="text-sm text-(--color-textMuted)">
              {t('home.showing', { shown: filtered.length, total: rows.length })}
            </span>
          ) : null}
        </div>
        {showTools && !allProjectsLoading ? (
          <div
            role="search"
            className="mb-4 grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] sm:items-end"
          >
            <Input
              id="home-search"
              type="search"
              label={t('home.searchLabel')}
              placeholder={t('home.searchPlaceholder')}
              value={query}
              autoComplete="off"
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(1);
              }}
            />
            {clients.length > 1 ? (
              <Select
                id="home-client"
                label={t('home.clientFilter')}
                value={client}
                onChange={(event) => {
                  setClient(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">{t('home.allClients')}</option>
                {clients.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </Select>
            ) : null}
          </div>
        ) : null}
        {allProjectsLoading ? (
          <LoadingState />
        ) : rows.length === 0 ? (
          <EmptyList>{me.isAdmin ? t('admin.noProjects') : t('home.noProjects')}</EmptyList>
        ) : filtered.length === 0 ? (
          <EmptyList>{t('home.noMatch')}</EmptyList>
        ) : (
          <>
            <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 lg:grid-cols-3">
              {visible.map((project) => (
                <ProjectCard
                  key={project.id}
                  project={project}
                  tile={tileOf.get(project.id) ?? ''}
                />
              ))}
            </ul>
            {filtered.length > HOME_PAGE_SIZE ? (
              <Pagination
                page={current}
                pageSize={HOME_PAGE_SIZE}
                total={filtered.length}
                onPageChange={setPage}
              />
            ) : null}
          </>
        )}
      </section>
    </div>
  );
}

/** Reads the projects this browser opened last; after mounting, as the server has no storage. */
function useRecentProjectIds(): string[] {
  const [ids, setIds] = useState<string[]>([]);
  useEffect(() => {
    setIds(readRecentProjects());
  }, []);
  return ids;
}

/** Container: wires the session hook into the view. */
export function Home() {
  const session = useHomeSession();
  const isAdmin = session.me?.isAdmin === true;
  const all = useAdminProjects(isAdmin);
  const recentIds = useRecentProjectIds();
  return (
    <HomeView
      {...session}
      allProjects={isAdmin ? (all.data?.items ?? null) : null}
      allProjectsLoading={isAdmin && all.isPending}
      recentIds={recentIds}
    />
  );
}
