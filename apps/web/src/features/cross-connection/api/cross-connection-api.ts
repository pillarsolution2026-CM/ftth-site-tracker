import {
  CrossConnectionListResponseSchema,
  crossConnectionFileName,
  type CrossConnectionListResponse,
} from '@ftth/shared';
import { bffBlob, bffJson, projectApiPath, saveBlob } from '@/shared/api/bff-client';

export const crossConnectionKey = (projectId: string) => ['cross-connection', projectId] as const;

export function getCrossConnection(projectId: string): Promise<CrossConnectionListResponse> {
  return bffJson(projectApiPath(projectId, '/cross-connection'), CrossConnectionListResponseSchema);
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
