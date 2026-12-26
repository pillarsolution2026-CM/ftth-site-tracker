import {
  DrawingStateSourceSchema,
  DrawingViewSchema,
  OfflineBundleSchema,
  PhotoUploadStatusSchema,
  SyncPushResponseSchema,
  EXPECTED_USER_HEADER,
  UPLOAD_OFFSET_HEADER,
  type DrawingStateSource,
  type DrawingView,
  type OfflineBundle,
  type PhotoUploadStatus,
  type SyncPushRequest,
  type SyncPushResponse,
} from '@ftth/shared';
import { ApiClientError, bffJson, projectApiPath, toClientError } from '@/shared/api/bff-client';
import type { RecordingTransport } from '../model/submit-engine';

/** Everything the screen asks of the server: the phone's sync contract through the BFF (ADR-067). */
export interface RecordingApi extends RecordingTransport {
  bootstrap(projectId: string, drawingId: string | null): Promise<OfflineBundle>;
  /** The drawing under a revision of the bundle (ADR-039 view); 404 while it is not rendered. */
  revisionView(projectId: string, revisionId: string): Promise<DrawingView>;
  /** ADR-097: the drawing with everything recorded on it (the caller's sites); 404 = not readable. */
  drawingState(projectId: string, drawingId: string): Promise<DrawingStateSource>;
}

const syncPath = (projectId: string, suffix: string) => projectApiPath(projectId, `/sync${suffix}`);
const UPLOAD_TIMEOUT_MS = 60_000;

async function sendChunk(
  path: string,
  offset: number,
  bytes: Uint8Array,
  expectedUser: string,
): Promise<Response> {
  try {
    return await fetch(path, {
      method: 'PUT',
      credentials: 'same-origin',
      headers: {
        'content-type': 'application/octet-stream',
        [UPLOAD_OFFSET_HEADER]: String(offset),
        [EXPECTED_USER_HEADER]: expectedUser,
      },
      body: bytes as unknown as BodyInit,
      signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
    });
  } catch {
    throw new ApiClientError('NETWORK', 0);
  }
}

/** One raw chunk (the proxy does not replay a body, so one retry after a token refresh). */
async function putChunk(
  projectId: string,
  photoId: string,
  offset: number,
  bytes: Uint8Array,
  expectedUser: string,
): Promise<PhotoUploadStatus> {
  const path = syncPath(projectId, `/photos/${encodeURIComponent(photoId)}/content`);
  let response = await sendChunk(path, offset, bytes, expectedUser);
  if (response.status === 401) {
    const body: unknown = await response
      .clone()
      .json()
      .catch(() => null);
    if (toClientError(401, body).code === 'TOKEN_EXPIRED') {
      response = await sendChunk(path, offset, bytes, expectedUser);
    }
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) throw toClientError(response.status, body);
  const parsed = PhotoUploadStatusSchema.safeParse(body);
  if (!parsed.success) throw new ApiClientError('INTERNAL', 502);
  return parsed.data;
}

export const recordingApi: RecordingApi = {
  // `asBuilt=2`: the page reads new elements, the new flags and the new refusals (ADR-097).
  bootstrap: (projectId, drawingId) =>
    bffJson(
      syncPath(
        projectId,
        `/bootstrap?${drawingId ? `drawingId=${encodeURIComponent(drawingId)}&` : ''}asBuilt=2`,
      ),
      OfflineBundleSchema,
    ),
  drawingState: (projectId, drawingId) =>
    bffJson(
      syncPath(projectId, `/drawings/${encodeURIComponent(drawingId)}/state`),
      DrawingStateSourceSchema,
    ),
  revisionView: (projectId, revisionId) =>
    bffJson(
      syncPath(projectId, `/revisions/${encodeURIComponent(revisionId)}/view`),
      DrawingViewSchema,
    ),
  push: (projectId, request: SyncPushRequest, expectedUser): Promise<SyncPushResponse> =>
    bffJson(syncPath(projectId, '/push'), SyncPushResponseSchema, {
      method: 'POST',
      body: request,
      headers: { [EXPECTED_USER_HEADER]: expectedUser },
    }),
  photoStatus: (projectId, photoId, expectedUser) =>
    bffJson(
      syncPath(projectId, `/photos/${encodeURIComponent(photoId)}`),
      PhotoUploadStatusSchema,
      {
        headers: { [EXPECTED_USER_HEADER]: expectedUser },
      },
    ),
  putChunk,
};
