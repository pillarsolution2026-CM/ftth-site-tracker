import { ApiErrorSchema, DrawingStateSourceSchema, type DrawingStateSource } from '@ftth/shared';
import { TransportError } from '@ftth/sync';

/**
 * The As-Built drawing state of one published drawing, the caller's sites only (ADR-097,
 * `GET /projects/:projectId/sync/drawings/:drawingId/state`). The phone keeps it to place the
 * executed part and to show what is left, offline.
 */
export async function fetchDrawingState(input: {
  baseUrl: string;
  projectId: string;
  drawingId: string;
  accessToken: string | null;
  fetchFn?: typeof fetch;
}): Promise<DrawingStateSource> {
  const doFetch = input.fetchFn ?? fetch;
  let response: Response;
  try {
    response = await doFetch(
      `${input.baseUrl}/projects/${input.projectId}/sync/drawings/${input.drawingId}/state`,
      { headers: input.accessToken ? { Authorization: `Bearer ${input.accessToken}` } : {} },
    );
  } catch {
    throw new TransportError('network');
  }
  const body: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const error = ApiErrorSchema.safeParse(body);
    throw new TransportError('http', response.status, error.success ? error.data.code : null);
  }
  return DrawingStateSourceSchema.parse(body);
}
