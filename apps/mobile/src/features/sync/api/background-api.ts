import {
  ApiErrorSchema,
  SyncDrawingBackgroundSchema,
  type DrawingView,
  type SyncDrawingBackground,
} from '@ftth/shared';
import { TransportError } from '@ftth/sync';
import { parseDrawingView } from '../../drawings/model/drawing-viewer';

interface Call {
  baseUrl: string;
  projectId: string;
  drawingId: string;
  accessToken: string | null;
  fetchFn?: typeof fetch;
}

async function get(input: Call, path: string): Promise<unknown> {
  const doFetch = input.fetchFn ?? fetch;
  let response: Response;
  try {
    response = await doFetch(`${input.baseUrl}/projects/${input.projectId}/sync/${path}`, {
      headers: input.accessToken ? { Authorization: `Bearer ${input.accessToken}` } : {},
    });
  } catch {
    throw new TransportError('network');
  }
  const body: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const error = ApiErrorSchema.safeParse(body);
    throw new TransportError('http', response.status, error.success ? error.data.code : null);
  }
  return body;
}

/** What the server holds for the drawing under the features (`GET …/sync/drawings/:id/background`). */
export async function fetchBackgroundMeta(input: Call): Promise<SyncDrawingBackground> {
  return SyncDrawingBackgroundSchema.parse(
    await get(input, `drawings/${input.drawingId}/background`),
  );
}

/**
 * The view of a revision's file (gzip JSON; the phone's network layer unpacks it), from the same
 * `…/sync/revisions/:id/view` the web's element map uses.
 */
export async function fetchBackgroundView(
  input: Call & { revisionId: string },
): Promise<DrawingView> {
  return parseDrawingView(await get(input, `revisions/${input.revisionId}/view`));
}
