import {
  CrossConnectionListResponseSchema,
  CrossConnectionSheetResponseSchema,
  type CrossConnectionListResponse,
  type CrossConnectionSheetResponse,
} from '@ftth/shared';
import type { AuthApi } from '../../auth/api/api-client';

export interface CrossConnectionApi {
  /** The project's cabinets with their missing list (ADR-068; a supervisor: his sites only). */
  list(projectId: string): Promise<CrossConnectionListResponse>;
  /** The accepted values of one cabinet's sheet (ADR-089). */
  sheet(
    projectId: string,
    siteId: string,
    cabinetKey: string,
  ): Promise<CrossConnectionSheetResponse>;
}

/** User test item 8: the web's cross-connection reads, called from the phone (online only). */
export function createCrossConnectionApi(auth: Pick<AuthApi, 'call'>): CrossConnectionApi {
  const base = (projectId: string) => `/projects/${encodeURIComponent(projectId)}/cross-connection`;
  return {
    list: (projectId) => auth.call(base(projectId), CrossConnectionListResponseSchema),
    sheet: (projectId, siteId, cabinetKey) =>
      auth.call(
        `${base(projectId)}/${encodeURIComponent(siteId)}/sheet?cabinet=${encodeURIComponent(cabinetKey)}`,
        CrossConnectionSheetResponseSchema,
      ),
  };
}
