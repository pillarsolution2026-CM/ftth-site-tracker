import type { MeResponse } from '@ftth/shared';
import { mayReadCrossConnection } from '../../cross-connection/model/cross-connection';
import { mayReadDrawings } from '../../drawings/model/drawings';
import { mayUseFinance } from '../../finance/model/finance';
import { mayManageTeam } from '../../people/model/people';
import { mayReviewProject } from '../../review/model/review-inbox';
import { mayManageWorkOrder } from '../../work-orders/model/work-orders';
import { homeProjects } from './home-projects';

/** The parts of a project, in the order the project page shows them. */
export const PROJECT_SECTIONS = [
  'map',
  'drawings',
  'review',
  'crossConnection',
  'workOrder',
  'finance',
  'team',
] as const;
export type ProjectSection = (typeof PROJECT_SECTIONS)[number];

type Me = Pick<MeResponse, 'isAdmin' | 'memberships' | 'adminProjects'>;

/**
 * The sections this user may open in a project (owner's UX round, 2026-12-12). The site map is
 * everyone's; the rest follow the same rights as before. Only one section: open it directly.
 * «الكروس كونكشن» (user test item 8) is for whoever reads it, the site supervisor included.
 */
export function projectSections(me: Me, projectId: string): ProjectSection[] {
  const allowed: Record<ProjectSection, boolean> = {
    map: true,
    drawings: mayReadDrawings(me, projectId),
    review: mayReviewProject(me, projectId),
    crossConnection: mayReadCrossConnection(me, projectId),
    workOrder: mayManageWorkOrder(me, projectId),
    finance: mayUseFinance(me, projectId),
    team: mayManageTeam(me, projectId),
  };
  return PROJECT_SECTIONS.filter((section) => allowed[section]);
}

/** The project's name as the user sees it on the home screen, for titles and paths. */
export function projectNameOf(me: Me | null, projectId: string): string {
  return me ? (homeProjects(me).find((p) => p.projectId === projectId)?.projectName ?? '') : '';
}
