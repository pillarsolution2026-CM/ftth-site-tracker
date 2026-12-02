'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { Button } from '@/shared/ui/button';
import { Icon, type IconName } from '@/shared/ui/icon';
import { Select } from '@/shared/ui/form-controls';
import { Notice } from '@/shared/ui/notice';
import { useI18n } from '@/shared/i18n/locale-provider';
import { ProjectAccessProvider } from '../hooks/project-access-context';
import { SignOutConfirm } from '@/features/auth/components/sign-out-confirm';
import type { SignOutConfirmState } from '@/features/auth/hooks/use-sign-out';
import { useProjectShell } from '../hooks/use-project-shell';
import type { ProjectAccess } from '../model/project-access';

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

const NAV_ICON: Record<string, IconName> = {
  workOrders: 'clipboard',
  cadFiles: 'file',
  designRevisions: 'layers',
  contract: 'folder',
  contractors: 'users',
  record: 'pencil',
  updates: 'list',
  crossConnection: 'link',
  asbuilt: 'route',
  supervisorSites: 'pin',
};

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
  const { t } = useI18n();

  if (state === 'loading') return <p role="status">{t('common.loading')}</p>;
  if (state === 'error') return <Notice kind="error">{t('errors.INTERNAL')}</Notice>;
  if (state === 'forbidden') return <Notice kind="error">{t('project.notMember')}</Notice>;

  const hasCurrent = projects.some((project) => project.id === projectId);
  return (
    <div className="flex w-full flex-col gap-4 md:flex-row md:items-start">
      {signOutConfirm ? <SignOutConfirm {...signOutConfirm} /> : null}
      <aside className="flex shrink-0 flex-col gap-4 rounded-2xl border border-(--color-border) bg-(--color-surface) p-3 shadow-(--shadow-card) md:sticky md:top-20 md:w-64">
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
          <p className="m-0 flex items-center gap-2 font-bold">
            <Icon name="map" className="text-(--color-brand)" />
            {projectName}
          </p>
        ) : null}
        <nav aria-label={t('nav.menu')}>
          <ul className="m-0 flex list-none flex-row flex-wrap gap-1 p-0 md:flex-col md:gap-0.5">
            {navItems.map((item) => (
              <li key={item.id}>
                <Link
                  href={item.href}
                  aria-current={item.active ? 'page' : undefined}
                  className={
                    'relative flex min-h-11 items-center gap-2.5 rounded-xl px-3 no-underline transition-colors ' +
                    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus) ' +
                    (item.active
                      ? 'bg-(--color-brandSoft) font-bold text-(--color-brand) ' +
                        'before:absolute before:inset-y-2 before:start-0 before:w-1 before:rounded-full before:bg-(--color-brand)'
                      : 'text-(--color-text) hover:bg-(--color-surfaceAlt)')
                  }
                >
                  <Icon
                    name={NAV_ICON[item.id] ?? 'grid'}
                    className={item.active ? '' : 'text-(--color-muted)'}
                  />
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <Button
          variant="ghost"
          onClick={onLogout}
          disabled={loggingOut}
          className="justify-start border-t-(--color-border)"
        >
          <Icon name="logout" />
          {t('common.logout')}
        </Button>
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
