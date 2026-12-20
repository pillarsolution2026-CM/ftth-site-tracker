import type { DrawingView, SyncDrawingBackground } from '@ftth/shared';
import type { Vault } from '../../../shared/crypto/vault';
import { BACKGROUND_MAX_GZIP_BYTES, drawingPlacement, placeView } from '../../cad/model/background';
import { parseDrawingView } from '../../drawings/model/drawing-viewer';
import type { TextFiles } from './bundle-cache';

/**
 * The drawing under the features of «خريطة الموقع», kept on the phone next to the drawing's bundle
 * (owner 2026-12-20) so it opens offline. One sealed file per user, project and drawing (ADR-025,
 * ADR-049 part B), holding the revision it belongs to: a newer published revision replaces it.
 * Already placed in the project CRS (`placeView`).
 */
export interface CachedBackground {
  drawingId: string;
  revisionId: string;
  view: DrawingView;
}

/** Why there is no drawing under the features. */
export type BackgroundState = 'loading' | 'ready' | 'notReady' | 'tooLarge' | 'unavailable';

export const backgroundFileName = (userId: string, projectId: string, drawingId: string) =>
  `background-${userId}-${projectId}-${drawingId}.json`;

export async function loadCachedBackground(
  files: TextFiles,
  vault: Vault,
  userId: string,
  projectId: string,
  drawingId: string,
  revisionId: string,
): Promise<CachedBackground | null> {
  try {
    const sealed = await files.readText(backgroundFileName(userId, projectId, drawingId));
    if (!sealed) return null;
    const raw = JSON.parse(await vault.openText(sealed)) as Record<string, unknown>;
    if (raw.drawingId !== drawingId || raw.revisionId !== revisionId) return null;
    return { drawingId, revisionId, view: parseDrawingView(raw.view) };
  } catch {
    return null;
  }
}

export async function saveBackground(
  files: TextFiles,
  vault: Vault,
  userId: string,
  projectId: string,
  background: CachedBackground,
): Promise<void> {
  const sealed = await vault.sealText(JSON.stringify(background));
  await files.writeText(backgroundFileName(userId, projectId, background.drawingId), sealed);
}

export async function deleteBackground(
  files: TextFiles,
  userId: string,
  projectId: string,
  drawingId: string,
): Promise<void> {
  const name = backgroundFileName(userId, projectId, drawingId);
  if (files.deleteText) await files.deleteText(name);
  else await files.writeText(name, '');
}

export interface BackgroundSource {
  meta(drawingId: string): Promise<SyncDrawingBackground>;
  view(drawingId: string, revisionId: string): Promise<DrawingView>;
}

/**
 * The background of the drawing's revision: from the phone when it holds that revision's, else
 * downloaded, placed and kept. A view the server has not prepared, or one too large to keep,
 * answers its state and nothing is downloaded.
 */
export async function obtainBackground(input: {
  files: TextFiles;
  vault: Vault;
  userId: string;
  projectId: string;
  drawingId: string;
  revisionId: string;
  source: BackgroundSource;
}): Promise<{ state: BackgroundState; background: CachedBackground | null }> {
  const { files, vault, userId, projectId, drawingId, revisionId, source } = input;
  const cached = await loadCachedBackground(files, vault, userId, projectId, drawingId, revisionId);
  if (cached) return { state: 'ready', background: cached };
  const meta = await source.meta(drawingId);
  // The server's latest may be newer than the bundle's: keep it only for the revision asked.
  if (meta.revisionId !== revisionId) return { state: 'unavailable', background: null };
  if (meta.status !== 'ready') return { state: 'notReady', background: null };
  if (meta.sizeBytes !== null && meta.sizeBytes > BACKGROUND_MAX_GZIP_BYTES) {
    return { state: 'tooLarge', background: null };
  }
  const view = placeView(await source.view(drawingId, revisionId), drawingPlacement(meta));
  const background = { drawingId, revisionId, view };
  try {
    await saveBackground(files, vault, userId, projectId, background);
  } catch {
    // Not kept (a full phone): shown now, downloaded again next time.
  }
  return { state: 'ready', background };
}
