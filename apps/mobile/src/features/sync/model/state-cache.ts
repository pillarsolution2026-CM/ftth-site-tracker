import { DrawingStateSourceSchema, type DrawingStateSource } from '@ftth/shared';
import type { Vault } from '../../../shared/crypto/vault';
import type { TextFiles } from './bundle-cache';

/**
 * The As-Built drawing state of a drawing (ADR-097), kept sealed on the phone next to the drawing's
 * bundle and its background: one file per user, project and drawing (ADR-025, ADR-049 part B), so it
 * opens offline. A file that is missing, unreadable or of another shape reads as «no state»: the
 * recording then falls back to the route's own line in the bundle and is never blocked.
 */
export const stateFileName = (userId: string, projectId: string, drawingId: string) =>
  `state-${userId}-${projectId}-${drawingId}.json`;

export async function loadCachedState(
  files: TextFiles,
  vault: Vault,
  userId: string,
  projectId: string,
  drawingId: string,
): Promise<DrawingStateSource | null> {
  try {
    const sealed = await files.readText(stateFileName(userId, projectId, drawingId));
    if (!sealed) return null;
    const parsed = DrawingStateSourceSchema.safeParse(JSON.parse(await vault.openText(sealed)));
    return parsed.success && parsed.data.drawing.drawingId === drawingId ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function saveState(
  files: TextFiles,
  vault: Vault,
  userId: string,
  projectId: string,
  source: DrawingStateSource,
): Promise<void> {
  const sealed = await vault.sealText(JSON.stringify(source));
  await files.writeText(stateFileName(userId, projectId, source.drawing.drawingId), sealed);
}

/** Never older than the one held: a late answer of an earlier request does not go back in time. */
export function newerState(
  held: DrawingStateSource | null,
  fresh: DrawingStateSource,
): DrawingStateSource {
  if (held === null || held.drawing.drawingId !== fresh.drawing.drawingId) return fresh;
  return Date.parse(fresh.serverTime) >= Date.parse(held.serverTime) ? fresh : held;
}
