import {
  EXECUTION_LIMITS,
  OpRejectionCodeSchema,
  PhotoUploadStatusSchema,
  SESSION_CHANGED,
  type OpRejectionCode,
  type PhotoUploadStatus,
  type SyncPushRequest,
  type SyncPushResponse,
} from '@ftth/shared';
import { ApiClientError } from '@/shared/api/bff-client';
import type { OutboxEntry, OutboxStore } from './outbox';

/**
 * The three calls of the sync contract the web sends from the outbox (the same as the phone,
 * ADR-067). `expectedUser` is the user who recorded the entry (ADR-069): the server answers 409
 * SESSION_CHANGED when somebody else is signed in now.
 */
export interface RecordingTransport {
  push(
    projectId: string,
    request: SyncPushRequest,
    expectedUser: string,
  ): Promise<SyncPushResponse>;
  photoStatus(projectId: string, photoId: string, expectedUser: string): Promise<PhotoUploadStatus>;
  putChunk(
    projectId: string,
    photoId: string,
    offset: number,
    bytes: Uint8Array,
    expectedUser: string,
  ): Promise<PhotoUploadStatus>;
}

/** `otherUser`: another person signed in on this browser; the entry waits for its own user. */
export type WaitReason = 'network' | 'server' | 'session' | 'otherUser';

/**
 * What one run of an entry came to.
 * - `done`: applied (or a duplicate) and every photo stored; the entry is gone.
 * - `rejected`: the server refused the operation for good. On the first save (the form is still
 *   filled) the entry is gone; met on a retry from the panel the entry is KEPT with the refusal
 *   stored (`refused`), so its work and photos are not lost; it is never sent again.
 * - `waiting`: a lost connection, a 5xx / 429 or an expired session; the entry stays and a retry
 *   sends the very same `clientOpId`.
 * - `failed`: something a retry alone will not mend. In the push phase (400, 403, 413…, not
 *   applied) it is treated like a rejection; in the photo phase (a photo the server refuses) the
 *   entry stays: the work is recorded and only the photo is missing.
 */
export type EntryOutcome =
  | { kind: 'done'; updateId: string }
  | { kind: 'rejected'; code: OpRejectionCode; details: Record<string, string> }
  | { kind: 'waiting'; reason: WaitReason }
  | { kind: 'failed'; code: string; phase: 'push' | 'photo' };

export interface EngineDeps {
  transport: RecordingTransport;
  store: OutboxStore;
  /** The first save of a filled form: a refusal removes the entry (the form keeps the work). */
  firstSave?: boolean;
  /** Bytes per upload request (≤ the server limit). */
  chunkBytes?: number;
  /** Complete uploads the server refused (sha256 / JPEG check) before a photo is given up. */
  maxChecksumFailures?: number;
}

class PhotoGivenUp extends Error {}

/** A 409 that says another user is signed in: not a refusal, not a moved offset. */
export function isSessionChanged(error: unknown): boolean {
  if (!(error instanceof ApiClientError) || error.status !== 409) return false;
  const details = error.details;
  return (
    typeof details === 'object' &&
    details !== null &&
    'reason' in details &&
    details.reason === SESSION_CHANGED
  );
}

function classify(error: unknown, phase: 'push' | 'photo'): EntryOutcome {
  if (!(error instanceof ApiClientError)) return { kind: 'waiting', reason: 'server' };
  if (isSessionChanged(error)) return { kind: 'waiting', reason: 'otherUser' };
  if (error.code === 'NETWORK') return { kind: 'waiting', reason: 'network' };
  if (error.status === 401) return { kind: 'waiting', reason: 'session' };
  if (error.status === 429 || error.status >= 500) return { kind: 'waiting', reason: 'server' };
  return { kind: 'failed', code: error.code, phase };
}

/** What the panel offers for discarding an entry; null = it may not be discarded. */
export type DiscardKind = 'plain' | 'maybeReceived' | 'photoGivenUp';

export function discardKind(
  entry: Pick<OutboxEntry, 'applied' | 'lastError' | 'refused'>,
): DiscardKind | null {
  if (entry.applied) return entry.lastError === 'PHOTO_FAILED' ? 'photoGivenUp' : null;
  if (entry.refused) return 'plain';
  const waiting =
    entry.lastError === 'network' ||
    entry.lastError === 'server' ||
    entry.lastError === 'session' ||
    entry.lastError === 'otherUser';
  // The push ended without an answer: the server may already hold the recording.
  return waiting ? 'maybeReceived' : 'plain';
}

const isHttp = (error: unknown, status: number): boolean =>
  error instanceof ApiClientError && error.status === status;

/** The status a 409 CONFLICT carries in its details (where the next chunk goes). */
function statusIn(error: unknown): PhotoUploadStatus | null {
  if (!(error instanceof ApiClientError)) return null;
  const parsed = PhotoUploadStatusSchema.safeParse(error.details);
  return parsed.success ? parsed.data : null;
}

async function uploadPhoto(entry: OutboxEntry, index: number, deps: EngineDeps): Promise<void> {
  const { transport } = deps;
  const photo = entry.photos[index];
  if (!photo) return;
  const chunkBytes = Math.min(
    deps.chunkBytes ?? EXECUTION_LIMITS.maxChunkBytes,
    EXECUTION_LIMITS.maxChunkBytes,
  );
  const maxFailures = deps.maxChecksumFailures ?? 3;
  const bytes = new Uint8Array(photo.bytes);
  let failures = 0;
  let status = await transport.photoStatus(entry.projectId, photo.photoId, entry.userId);
  while (status.state !== 'stored') {
    const offset = status.receivedBytes;
    if (offset >= bytes.length) throw new PhotoGivenUp('The server holds all bytes but not stored');
    const chunk = bytes.subarray(offset, Math.min(offset + chunkBytes, bytes.length));
    try {
      status = await transport.putChunk(
        entry.projectId,
        photo.photoId,
        offset,
        chunk,
        entry.userId,
      );
    } catch (error) {
      // 422: the complete file failed the sha256 / JPEG check and the server discarded it.
      // 409: the offset moved (e.g. a lost response); both resume from the server's own status.
      if (isSessionChanged(error)) throw error;
      if (isHttp(error, 422)) {
        failures += 1;
        if (failures >= maxFailures) throw new PhotoGivenUp('Checksum refused');
      } else if (!isHttp(error, 409)) {
        throw error;
      }
      status =
        statusIn(error) ??
        (await transport.photoStatus(entry.projectId, photo.photoId, entry.userId));
    }
  }
}

/** Keeps the entry and says why it is waiting or failed (a stored entry is the user's safety net). */
async function keep(
  entry: OutboxEntry,
  outcome: EntryOutcome,
  store: OutboxStore,
): Promise<EntryOutcome> {
  const lastError =
    outcome.kind === 'waiting' ? outcome.reason : outcome.kind === 'failed' ? outcome.code : null;
  await store.put({ ...entry, attempts: entry.attempts + 1, lastError }).catch(() => undefined);
  return outcome;
}

/**
 * Sends one entry as far as it goes. Every step is safe to repeat: the server answers a resent
 * `clientOpId` with `duplicate` and resumes a photo from its own offset, so a run may be cut at
 * any point and simply run again.
 */
/** The outcome a refused entry reports again (it is never sent again with the same id). */
function refusedOutcome(refused: NonNullable<OutboxEntry['refused']>): EntryOutcome {
  const code = OpRejectionCodeSchema.safeParse(refused.code);
  return code.success
    ? { kind: 'rejected', code: code.data, details: refused.details }
    : { kind: 'failed', code: refused.code, phase: 'push' };
}

/**
 * A refusal of the push. The first save removes the entry (the form still holds the work); a
 * retry from the panel keeps it with the refusal stored, so the work and photos are not lost.
 */
async function refuse(
  entry: OutboxEntry,
  refused: NonNullable<OutboxEntry['refused']>,
  deps: EngineDeps,
): Promise<EntryOutcome> {
  if (deps.firstSave) {
    await deps.store.remove(entry.userId, entry.projectId, entry.id);
  } else {
    await deps.store.put({ ...entry, refused, attempts: entry.attempts + 1, lastError: null });
  }
  return refusedOutcome(refused);
}

export async function runEntry(initial: OutboxEntry, deps: EngineDeps): Promise<EntryOutcome> {
  const { transport, store } = deps;
  let entry = initial;
  if (entry.refused) return refusedOutcome(entry.refused);

  if (!entry.applied) {
    let response: SyncPushResponse;
    try {
      response = await transport.push(
        entry.projectId,
        { deviceId: entry.deviceId, asBuilt: '2', ops: [entry.op] },
        entry.userId,
      );
    } catch (error) {
      const outcome = classify(error, 'push');
      if (outcome.kind === 'failed')
        return refuse(entry, { code: outcome.code, details: {} }, deps);
      return keep(entry, outcome, store);
    }
    const result = response.results.find((r) => r.clientOpId === entry.op.clientOpId);
    if (!result) return refuse(entry, { code: 'INTERNAL', details: {} }, deps);
    if (result.outcome === 'rejected') {
      return refuse(entry, { code: result.code, details: result.details ?? {} }, deps);
    }
    entry = { ...entry, applied: true, updateId: result.updateId, lastError: null };
    await store.put(entry);
  }

  for (const [index, photo] of entry.photos.entries()) {
    if (photo.stored) continue;
    try {
      await uploadPhoto(entry, index, deps);
    } catch (error) {
      if (error instanceof PhotoGivenUp || isHttp(error, 404) || isHttp(error, 413)) {
        return keep(entry, { kind: 'failed', code: 'PHOTO_FAILED', phase: 'photo' }, store);
      }
      return keep(entry, classify(error, 'photo'), store);
    }
    entry = {
      ...entry,
      photos: entry.photos.map((p, i) => (i === index ? { ...p, stored: true } : p)),
    };
    await store.put(entry);
  }

  await store.remove(entry.userId, entry.projectId, entry.id);
  return { kind: 'done', updateId: entry.updateId ?? '' };
}
