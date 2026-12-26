import {
  AsBuiltExportSchema,
  CertificateDrawingListResponseSchema,
  type AsBuiltExport,
  type CertificateDrawingListResponse,
} from '@ftth/shared';
import { bffJson, projectApiPath } from '@/shared/api/bff-client';

/** ADR-097: the DXF drawings frozen by a certificate's issue or revision. */
const base = (projectId: string, id: string) =>
  projectApiPath(projectId, `/certificates/${encodeURIComponent(id)}/drawings`);

/** `version` null = the latest. */
export function listCertificateDrawings(
  projectId: string,
  id: string,
  version: number | null,
): Promise<CertificateDrawingListResponse> {
  const query = version === null ? '' : `?version=${String(version)}`;
  return bffJson(`${base(projectId, id)}${query}`, CertificateDrawingListResponseSchema);
}

export function retryCertificateDrawing(
  projectId: string,
  id: string,
  exportId: string,
): Promise<AsBuiltExport> {
  return bffJson(
    `${base(projectId, id)}/${encodeURIComponent(exportId)}/retry`,
    AsBuiltExportSchema,
    { method: 'POST', body: {} },
  );
}

/** The file is a plain link: the BFF carries the cookie, the browser saves it. */
export function certificateDrawingFileUrl(projectId: string, id: string, exportId: string): string {
  return `${base(projectId, id)}/${encodeURIComponent(exportId)}/file`;
}
