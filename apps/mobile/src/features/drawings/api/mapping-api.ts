import {
  CadMappingSchema,
  CadMappingViewSchema,
  DesignRevisionSummarySchema,
  PlacementDrawingSchema,
  SecondaryPlacementSuggestionSchema,
  type CadMapping,
  type CadMappingInput,
  type CadMappingView,
  type DesignRevisionSummary,
  type PlacementDrawing,
  type SecondaryPlacementSuggestion,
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
    /** Items and route lines in drawing units, classified by the saved rules (ADR-035/037). */
    placementDrawing: (projectId: string, cadFileId: string): Promise<PlacementDrawing> =>
      auth.call(`${mapping(projectId, cadFileId)}/placement-drawing`, PlacementDrawingSchema),
    /** A Secondary's control points from the cabinets shared with the placed General (ADR-042 G). */
    generalCabinets: (
      projectId: string,
      cadFileId: string,
    ): Promise<SecondaryPlacementSuggestion> =>
      auth.call(
        `/projects/${projectId}/cad-files/${cadFileId}/placement/general-cabinets`,
        SecondaryPlacementSuggestionSchema,
      ),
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
