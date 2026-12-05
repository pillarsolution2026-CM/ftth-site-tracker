import {
  DesignRevisionDetailSchema,
  DrawingProblemListSchema,
  PublishReadinessSchema,
  type DesignRevisionDetail,
  type DrawingProblemList,
  type PublishReadiness,
} from '@ftth/shared';
import type { AuthApi } from '../../auth/api/api-client';

/**
 * A site's publishing on the phone (ADR-038, ADR-049 part B, ADR-074 part 5-B), with the web's
 * routes: the checklist of a site, one publish of all its drafts, and a revision's summary,
 * problems and discard. `design:read` to read, `design:write` / publish to act; the server checks.
 */
export function createPublishApi(auth: Pick<AuthApi, 'call'>) {
  const revision = (projectId: string, id: string) =>
    `/projects/${projectId}/design-revisions/${id}`;
  return {
    siteReadiness: (projectId: string, siteId: string): Promise<PublishReadiness> =>
      auth.call(`/projects/${projectId}/sites/${siteId}/publish-readiness`, PublishReadinessSchema),
    /** Publishes the SITE of the revision: every draft of it, with one revision number. */
    publish: (
      projectId: string,
      revisionId: string,
      acknowledgeOpenItems: boolean,
    ): Promise<DesignRevisionDetail> =>
      auth.call(`${revision(projectId, revisionId)}/publish`, DesignRevisionDetailSchema, {
        method: 'POST',
        body: { acknowledgeOpenItems },
      }),
    getRevision: (projectId: string, revisionId: string): Promise<DesignRevisionDetail> =>
      auth.call(revision(projectId, revisionId), DesignRevisionDetailSchema),
    problems: (projectId: string, revisionId: string): Promise<DrawingProblemList> =>
      auth.call(`${revision(projectId, revisionId)}/problems`, DrawingProblemListSchema),
    discard: (projectId: string, revisionId: string): Promise<DesignRevisionDetail> =>
      auth.call(`${revision(projectId, revisionId)}/discard`, DesignRevisionDetailSchema, {
        method: 'POST',
      }),
  };
}

export type PublishApi = ReturnType<typeof createPublishApi>;
