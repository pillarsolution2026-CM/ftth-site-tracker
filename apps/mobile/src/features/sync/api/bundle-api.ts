import { ApiErrorSchema, OfflineBundleSchema, type OfflineBundle } from '@ftth/shared';
import { TransportError } from '@ftth/sync';

/** Downloads the offline bundle (`GET /projects/:projectId/sync/bootstrap`). */
export async function fetchOfflineBundle(input: {
  baseUrl: string;
  projectId: string;
  /** The drawing to download (ADR-049 part B); without it the server sends the General published last. */
  drawingId?: string | null;
  accessToken: string | null;
  fetchFn?: typeof fetch;
}): Promise<OfflineBundle> {
  const doFetch = input.fetchFn ?? fetch;
  // ADR-097: `asBuilt=2` says this phone reads the new elements, kinds and flags; without it the
  // server hides them (an older phone parses closed lists).
  const query = `?${input.drawingId ? `drawingId=${encodeURIComponent(input.drawingId)}&` : ''}asBuilt=2`;
  let response: Response;
  try {
    response = await doFetch(
      `${input.baseUrl}/projects/${input.projectId}/sync/bootstrap${query}`,
      {
        headers: input.accessToken ? { Authorization: `Bearer ${input.accessToken}` } : {},
      },
    );
  } catch {
    throw new TransportError('network');
  }
  const body: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const error = ApiErrorSchema.safeParse(body);
    throw new TransportError('http', response.status, error.success ? error.data.code : null);
  }
  return OfflineBundleSchema.parse(body);
}
