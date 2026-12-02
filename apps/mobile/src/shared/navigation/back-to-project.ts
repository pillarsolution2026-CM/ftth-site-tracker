/** The part of expo-router's router this needs, so it is testable without a navigator. */
export interface BackRouter {
  canGoBack(): boolean;
  back(): void;
  replace(href: string): void;
}

/**
 * Back to the drawing of the project. A screen opened straight from its address (a reload on the
 * web build, ADR-072) has nothing to go back to: it goes to the project's drawing instead of
 * staying where it is.
 */
export function backToProject(router: BackRouter, projectId: string): void {
  if (router.canGoBack()) router.back();
  else router.replace(`/project/${projectId}`);
}
