'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '@/shared/ui/button';
import { Select } from '@/shared/ui/form-controls';
import { Notice } from '@/shared/ui/notice';
import { navItemClass } from '@/shared/ui/nav-item';
import { NavIcon, isNavIconName } from '@/shared/ui/nav-icon';
import { useI18n } from '@/shared/i18n/locale-provider';
import { ProjectAccessProvider } from '../hooks/project-access-context';
import { SignOutConfirm } from '@/features/auth/components/sign-out-confirm';
import type { SignOutConfirmState } from '@/features/auth/hooks/use-sign-out';
import { useProjectShell } from '../hooks/use-project-shell';
import type { ProjectAccess } from '../model/project-access';
import { LoadingState } from '@/shared/ui/list-state';
import { rememberProject } from '../model/recent-projects';

const HOME_LINK =
  'group flex min-h-11 items-center gap-2 rounded-lg border border-(--color-border) bg-(--color-surfaceMuted)/60 px-3 text-sm font-semibold text-(--color-link) transition-colors hover:border-(--color-link) hover:bg-(--color-brand)/8 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus) motion-reduce:transition-none';

export interface ProjectShellViewProps {
  state: 'loading' | 'error' | 'forbidden' | 'ready';
  projectId: string;
  projectName: string | null;
  projects: { id: string; name: string }[];
  navItems: { id: string; label: string; href: string; active: boolean }[];
  loggingOut: boolean;
  onSwitchProject: (projectId: string) => void;
  onLogout: () => void;
  /** Asked before signing out with unsent recordings (ADR-069). */
  signOutConfirm?: SignOutConfirmState;
  children: ReactNode;
}

/** Presentational: sidebar with project switcher and permission-filtered navigation. */
export function ProjectShellView({
  state,
  projectId,
  projectName,
  projects,
  navItems,
  loggingOut,
  onSwitchProject,
  onLogout,
  signOutConfirm = null,
  children,
}: ProjectShellViewProps) {
  const { t, locale } = useI18n();
  const active = navItems.find((item) => item.active);
  // User test item 43: on a phone the menu folds behind one button naming the current page (a
  // sideways strip cut the names and filled the first screen); another page folds it again.
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => setMenuOpen(false), [active?.id]);

  if (state === 'loading') return <LoadingState />;
  if (state === 'error') return <Notice kind="error">{t('errors.INTERNAL')}</Notice>;
  if (state === 'forbidden') return <Notice kind="error">{t('project.notMember')}</Notice>;

  const hasCurrent = projects.some((project) => project.id === projectId);
  return (
    <div className="flex w-full flex-col gap-4 md:flex-row md:items-start">
      {signOutConfirm ? <SignOutConfirm {...signOutConfirm} /> : null}
      <aside className="flex shrink-0 flex-col gap-3 overflow-hidden rounded-2xl border border-(--color-border) bg-(--color-surface) p-3 shadow-(--shadow-card) md:sticky md:top-4 md:w-68">
        <button
          type="button"
          aria-expanded={menuOpen}
          aria-controls="project-menu"
          onClick={() => setMenuOpen((open) => !open)}
          className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus) md:hidden"
        >
          <NavIcon name="menu" />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-sm text-(--color-textMuted)">{t('nav.menu')}</span>
            <span className="font-semibold">{active?.label ?? projectName ?? ''}</span>
          </span>
          <span aria-hidden="true">{menuOpen ? '▴' : '▾'}</span>
        </button>
        <div id="project-menu" className={`${menuOpen ? 'flex' : 'hidden'} flex-col gap-3 md:flex`}>
          <Link href={`/${locale}`} prefetch={false} className={HOME_LINK}>
            <NavIcon name="home" />
            <span>{t('home.backHome')}</span>
          </Link>
          {projects.length > 0 ? (
            <Select
              id="project-switcher"
              label={t('project.switcher')}
              value={projectId}
              onChange={(event) => onSwitchProject(event.target.value)}
            >
              {hasCurrent ? null : <option value={projectId}>{projectName ?? projectId}</option>}
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </Select>
          ) : projectName ? (
            <p className="px-1 text-lg font-bold">{projectName}</p>
          ) : null}
          <nav aria-label={t('nav.menu')}>
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              {navItems.map((item) => (
                <li key={item.id}>
                  <Link
                    href={item.href}
                    aria-current={item.active ? 'page' : undefined}
                    className={navItemClass(item.active)}
                  >
                    {isNavIconName(item.id) ? <NavIcon name={item.id} /> : null}
                    <span>{item.label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <div className="border-t border-(--color-border) pt-3">
            <Button variant="outline" className="w-full" onClick={onLogout} disabled={loggingOut}>
              <NavIcon name="logout" className="rtl:-scale-x-100" />
              {t('common.logout')}
            </Button>
          </div>
        </div>
      </aside>
      <section className="min-w-0 flex-1" aria-label={projectName ?? t('nav.content')}>
        {children}
      </section>
    </div>
  );
}

/** Container: session, access and navigation for one project. */
export function ProjectShell({ projectId, children }: { projectId: string; children: ReactNode }) {
  const shell = useProjectShell(projectId);
  const ready = shell.state === 'ready';
  useEffect(() => {
    if (ready) rememberProject(projectId);
  }, [ready, projectId]);
  const access: ProjectAccess = shell.access ?? { status: 'not_member' };
  return (
    <ProjectAccessProvider projectId={projectId} access={access}>
      <ProjectShellView
        state={shell.state}
        projectId={projectId}
        projectName={shell.projectName}
        projects={shell.projects}
        navItems={shell.navItems}
        loggingOut={shell.loggingOut}
        onSwitchProject={shell.switchProject}
        onLogout={shell.onLogout}
        signOutConfirm={shell.signOutConfirm}
      >
        {children}
      </ProjectShellView>
    </ProjectAccessProvider>
  );
}
