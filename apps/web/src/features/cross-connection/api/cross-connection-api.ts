import {
  CrossConnectionListResponseSchema,
  CrossConnectionSheetResponseSchema,
  crossConnectionFileName,
  type CrossConnectionListResponse,
  type CrossConnectionSheetResponse,
} from '@ftth/shared';
import { bffBlob, bffJson, projectApiPath, saveBlob } from '@/shared/api/bff-client';

export const crossConnectionKey = (projectId: string) => ['cross-connection', projectId] as const;

export function getCrossConnection(projectId: string): Promise<CrossConnectionListResponse> {
  return bffJson(projectApiPath(projectId, '/cross-connection'), CrossConnectionListResponseSchema);
}

export const crossConnectionSheetKey = (projectId: string, siteId: string, cabinetKey: string) =>
  ['cross-connection', projectId, 'sheet', siteId, cabinetKey] as const;

/** ADR-089: the values of one cabinet's sheet; the cabinet key is encoded as a query value. */
export function getCrossConnectionSheet(
  projectId: string,
  siteId: string,
  cabinetKey: string,
): Promise<CrossConnectionSheetResponse> {
  return bffJson(
    `${projectApiPath(projectId, `/cross-connection/${encodeURIComponent(siteId)}/sheet`)}?cabinet=${encodeURIComponent(cabinetKey)}`,
    CrossConnectionSheetResponseSchema,
  );
}

/** Path of the sheet of one cabinet (BFF); the cabinet key is encoded as a query value. */
export function sheetPath(projectId: string, siteId: string, cabinetKey: string): string {
  return `${projectApiPath(projectId, `/cross-connection/${encodeURIComponent(siteId)}/sheet.xlsx`)}?cabinet=${encodeURIComponent(cabinetKey)}`;
}

export async function downloadSheet(
  projectId: string,
  siteId: string,
  cabinetKey: string,
): Promise<void> {
  saveBlob(
    await bffBlob(sheetPath(projectId, siteId, cabinetKey)),
    crossConnectionFileName(cabinetKey),
  );
}
