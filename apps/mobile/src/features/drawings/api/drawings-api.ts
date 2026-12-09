import {
  CadFileDetailSchema,
  CadFileListResponseSchema,
  CadFileLogResponseSchema,
  CadFileSummarySchema,
  DrawingViewStateSchema,
  SiteDrawingsResponseSchema,
  type CadFileDetail,
  type CadFileListResponse,
  type CadFileSummary,
  type DrawingView,
  type DrawingViewState,
  type SiteDrawingsResponse,
  type UploadCadFileQuery,
} from '@ftth/shared';
import type { AuthApi } from '../../auth/api/api-client';
import { appendPickedFile, type PickedFile } from '../../../shared/device/pick-file';
import { parseDrawingView } from '../model/drawing-viewer';

/** A 204 No Content answer: nothing to read. */
const NO_CONTENT = { parse: (): null => null };

/**
 * The project's drawings on the phone (ADR-049, ADR-074 part 5-A), with the web's routes:
 * `cad_files:read` (admin, PM, QC) to read, `cad_files:write` / `design:write` (admin, PM) to
 * upload, link or withdraw. The server checks every call.
 */
export function createDrawingsApi(auth: Pick<AuthApi, 'call' | 'upload'>) {
  const files = (projectId: string) => `/projects/${projectId}/cad-files`;
  const drawings = (projectId: string) => `/projects/${projectId}/site-drawings`;
  return {
    siteDrawings: (projectId: string): Promise<SiteDrawingsResponse> =>
      auth.call(drawings(projectId), SiteDrawingsResponseSchema),
    listFiles: (projectId: string): Promise<CadFileListResponse> =>
      auth.call(files(projectId), CadFileListResponseSchema),
    getFile: (projectId: string, cadFileId: string): Promise<CadFileDetail> =>
      auth.call(`${files(projectId)}/${cadFileId}`, CadFileDetailSchema),
    fileLog: (projectId: string, cadFileId: string): Promise<string> =>
      auth
        .call(`${files(projectId)}/${cadFileId}/log`, CadFileLogResponseSchema)
        .then((answer) => answer.log),
    reprocess: (projectId: string, cadFileId: string): Promise<CadFileSummary> =>
      auth.call(`${files(projectId)}/${cadFileId}/reprocess`, CadFileSummarySchema, {
        method: 'POST',
      }),
    /** A new drawing of the kind in the site, or a new version of `drawingId`. */
    upload: (
      projectId: string,
      query: UploadCadFileQuery,
      file: PickedFile,
    ): Promise<CadFileSummary> => {
      const params = new URLSearchParams({
        siteId: query.siteId,
        kind: query.kind,
        target: query.target,
      });
      if (query.drawingId) params.set('drawingId', query.drawingId);
      return auth.upload(`${files(projectId)}?${params.toString()}`, CadFileSummarySchema, () => {
        const form = new FormData();
        appendPickedFile(form, 'file', file);
        return form;
      });
    },
    assignSite: (projectId: string, drawingId: string, siteId: string): Promise<null> =>
      auth.call(`${drawings(projectId)}/${drawingId}/assign-site`, NO_CONTENT, {
        method: 'POST',
        body: { siteId },
      }),
    withdraw: (projectId: string, drawingId: string): Promise<null> =>
      auth.call(`${drawings(projectId)}/${drawingId}/withdraw`, NO_CONTENT, { method: 'POST' }),
    /** «عارض الرسومات» (ADR-039, ADR-077): is the server's view of the file ready. */
    viewState: (projectId: string, cadFileId: string): Promise<DrawingViewState> =>
      auth.call(`${files(projectId)}/${cadFileId}/view/status`, DrawingViewStateSchema),
    /** Asks the server to prepare the view (`design:write`: admin, PM). */
    requestView: (projectId: string, cadFileId: string): Promise<DrawingViewState> =>
      auth.call(`${files(projectId)}/${cadFileId}/view`, DrawingViewStateSchema, {
        method: 'POST',
      }),
    /** The view itself (gzip JSON; the phone's network layer unpacks it). */
    view: (projectId: string, cadFileId: string): Promise<DrawingView> =>
      auth.call(`${files(projectId)}/${cadFileId}/view`, { parse: parseDrawingView }),
  };
}

export type DrawingsApi = ReturnType<typeof createDrawingsApi>;
