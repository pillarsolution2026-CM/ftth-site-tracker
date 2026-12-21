import type { MeResponse, Role } from '@ftth/shared';

/** One card on the home screen: a project and the role it is opened with. */
export interface HomeProject {
  projectId: string;
  projectName: string;
  role: Role;
  /** A supervisor's sites (ADR-054); empty for project-wide roles and for an admin. */
  siteIds: string[];
}

/**
 * The projects on the home screen: the user's memberships, then (ADR-073) every other project
 * for a platform admin, opened as «مدير النظام» with the whole project in reach. A project the
 * admin is also assigned to keeps its membership card only, so it never shows twice.
 */
export function homeProjects(
  me: Pick<MeResponse, 'isAdmin' | 'memberships' | 'adminProjects'>,
): HomeProject[] {
  const cards: HomeProject[] = me.memberships.map((membership) => ({
    projectId: membership.projectId,
    projectName: membership.projectName,
    role: membership.role,
    siteIds: membership.siteIds,
  }));
  if (!me.isAdmin) return cards;
  const listed = new Set(cards.map((card) => card.projectId));
  for (const project of me.adminProjects ?? []) {
    if (listed.has(project.projectId)) continue;
    listed.add(project.projectId);
    cards.push({ ...project, role: 'admin', siteIds: [] });
  }
  return cards;
}

/** The home screen shows a search box once a user has more projects than this. */
export const HOME_SEARCH_FROM = 6;

/** Case-, hamza-, taa-marbuta- and alef-maqsura-insensitive form, so «احمد» finds «أحمد». */
export function searchForm(text: string): string {
  return text
    .toLocaleLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The cards whose project name contains the query (all of them for an empty query). */
export function filterHomeProjects(cards: HomeProject[], query: string): HomeProject[] {
  const needle = searchForm(query);
  if (!needle) return cards;
  return cards.filter((card) => searchForm(card.projectName).includes(needle));
}
