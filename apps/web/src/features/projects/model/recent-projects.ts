/**
 * Projects this browser opened last, newest first (ids only, no names or data), so the home page
 * can put them on top when there are many projects. Device-local; never trusted for access: the
 * home page only shows ids that are also in the user's own list.
 */
export const RECENT_PROJECTS_KEY = 'ftth.recentProjects';
export const RECENT_PROJECTS_MAX = 4;

export function readRecentProjects(): string[] {
  try {
    const raw = globalThis.localStorage?.getItem(RECENT_PROJECTS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === 'string').slice(0, RECENT_PROJECTS_MAX)
      : [];
  } catch {
    return [];
  }
}

export function rememberProject(projectId: string): void {
  try {
    const next = [projectId, ...readRecentProjects().filter((id) => id !== projectId)];
    globalThis.localStorage?.setItem(
      RECENT_PROJECTS_KEY,
      JSON.stringify(next.slice(0, RECENT_PROJECTS_MAX)),
    );
  } catch {
    // Storage full or blocked: the list is a convenience only.
  }
}
