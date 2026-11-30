import {
  CertificateMaterialsResponseSchema,
  type CertificateMaterialsResponse,
} from '@ftth/shared';
import { bffBlob, bffJson, projectApiPath, saveBlob } from '@/shared/api/bff-client';

/** ADR-065 part 7-C: the materials used by one client certificate (live for a draft). */
const base = (projectId: string, id: string) =>
  projectApiPath(projectId, `/certificates/${encodeURIComponent(id)}/materials`);
const versioned = (path: string, version: number | null) =>
  version === null ? path : `${path}?version=${String(version)}`;

/** `version` null = the draft's live rows. */
export function getCertificateMaterials(
  projectId: string,
  id: string,
  version: number | null,
): Promise<CertificateMaterialsResponse> {
  return bffJson(versioned(base(projectId, id), version), CertificateMaterialsResponseSchema);
}

/** Path of the Excel sheet of the materials of one issued version. */
export function materialsFilePath(projectId: string, id: string, version: number): string {
  return versioned(`${base(projectId, id)}.xlsx`, version);
}

/** Fetches the sheet (a 409 comes back as ApiClientError with `details.reason`) and saves it. */
export async function downloadMaterialsSheet(
  projectId: string,
  id: string,
  version: number,
  fileName: string,
): Promise<void> {
  saveBlob(await bffBlob(materialsFilePath(projectId, id, version)), fileName);
}
