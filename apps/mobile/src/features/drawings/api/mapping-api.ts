import {
  CadMappingSchema,
  CadMappingViewSchema,
  DesignRevisionSummarySchema,
  type CadMapping,
  type CadMappingInput,
  type CadMappingView,
  type DesignRevisionSummary,
} from '@ftth/shared';
import type { AuthApi } from '../../auth/api/api-client';

/**
 * A file's layer mapping and the revision built from it (ADR-017, ADR-041, ADR-074 part 5-C1),
 * with the web's routes: `cad_files:read` to read, `cad_files:write` to save, `design:write` to
 * build or rebuild. The server checks every call.
 */
export function createMappingApi(auth: Pick<AuthApi, 'call'>) {
  const mapping = (projectId: string, cadFileId: string) =>
    `/projects/${projectId}/cad-files/${cadFileId}/mapping`;
  return {
    getMapping: (projectId: string, cadFileId: string): Promise<CadMappingView> =>
      auth.call(mapping(projectId, cadFileId), CadMappingViewSchema),
    saveMapping: (
      projectId: string,
      cadFileId: string,
      input: CadMappingInput,
    ): Promise<CadMapping> =>
      auth.call(mapping(projectId, cadFileId), CadMappingSchema, { method: 'PUT', body: input }),
    /** Queues a build from the saved mapping (the revision starts as `queued`). */
    build: (
      projectId: string,
      cadFileId: string,
      mappingVersion: number,
    ): Promise<DesignRevisionSummary> =>
      auth.call(`/projects/${projectId}/design-revisions`, DesignRevisionSummarySchema, {
        method: 'POST',
        body: { cadFileId, mappingVersion },
      }),
    /** Discards the draft and builds the same file again with the saved mapping. */
    rebuild: (
      projectId: string,
      revisionId: string,
      mappingVersion: number,
    ): Promise<DesignRevisionSummary> =>
      auth.call(
        `/projects/${projectId}/design-revisions/${revisionId}/rebuild`,
        DesignRevisionSummarySchema,
        { method: 'POST', body: { mappingVersion } },
      ),
  };
}

export type MappingApi = ReturnType<typeof createMappingApi>;
