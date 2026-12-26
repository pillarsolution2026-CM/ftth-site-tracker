import { describe, expect, it } from 'vitest';
import { RecordUpdateOpSchema, type PhotoUploadStatus } from '@ftth/shared';
import { ApiClientError } from '@/shared/api/bff-client';
import { ROUTE, fakeServices, must } from '../testing/fixtures';
import { DEVICE_ID_KEY, createMemoryOutbox, deviceIdOf, type OutboxEntry } from './outbox';
import { describeRejection, lastErrorMessage } from './rejection';
import { unsyncedTotals } from './recording-rules';
import { discardKind, runEntry, type RecordingTransport } from './submit-engine';

const OP_ID = '0b8fad5b-d9cb-469f-a165-0000000000a1';
const PHOTO = '0b8fad5b-d9cb-469f-a165-0000000000a2';

function entry(photoBytes = 10): OutboxEntry {
  return {
    id: OP_ID,
    userId: 'u1',
    projectId: 'p1',
    deviceId: '0c8fad5b-d9cb-469f-a165-70867728950a',
    op: RecordUpdateOpSchema.parse({
      kind: 'execution_update.record',
      clientOpId: OP_ID,
      capturedAt: '2026-12-01T09:00:00.000Z',
      payload: {
        featureId: ROUTE,
        drawingId: null,
        designRevisionId: '4f8fad5b-d9cb-469f-a165-70867728950a',
        workType: 'civil',
        lines: [
          {
            workOrderItemId: '6f8fad5b-d9cb-469f-a165-70867728950a',
            quantity: '1',
            role: 'work',
            performer: { kind: 'self' },
          },
        ],
        label: null,
        note: null,
        gps: null,
        photos: [
          {
            photoId: PHOTO,
            requirementKey: 'general',
            sha256: 'a'.repeat(64),
            sizeBytes: photoBytes,
            contentType: 'image/jpeg',
            takenAt: '2026-12-01T09:00:00.000Z',
            gps: null,
          },
        ],
        acknowledgedWarnings: [],
        workDate: '2026-12-01',
      },
    }),
    photos: [
      {
        photoId: PHOTO,
        bytes: new Uint8Array(photoBytes).buffer,
        sizeBytes: photoBytes,
        stored: false,
      },
    ],
    applied: false,
    updateId: null,
    createdAt: '2026-12-01T09:00:00.000Z',
    summary: { elementLabel: null, workType: 'civil', lineCount: 1 },
    attempts: 0,
    drawingId: null,
    refused: null,
    lastError: null,
  };
}

/** A server that holds uploads and can be told to fail. */
function server(options: { pushFail?: number; chunkChunks?: number } = {}) {
  const log = { pushIds: [] as string[], offsets: [] as number[], pushes: 0 };
  const held = { received: 0, cut: false };
  const transport: RecordingTransport = {
    push: async (_p, request) => {
      log.pushes += 1;
      const op = must(request.ops[0]);
      log.pushIds.push(op.clientOpId);
      if (log.pushes <= (options.pushFail ?? 0)) throw new ApiClientError('NETWORK', 0);
      return {
        serverTime: '2026-12-01T09:00:01.000Z',
        results: [
          {
            clientOpId: op.clientOpId,
            outcome: log.pushes === 1 ? 'applied' : 'duplicate',
            updateId: '0a8fad5b-d9cb-469f-a165-70867728950a',
          },
        ],
      };
    },
    photoStatus: async (_p, photoId): Promise<PhotoUploadStatus> => ({
      photoId,
      sizeBytes: 10,
      receivedBytes: held.received,
      state: held.received >= 10 ? 'stored' : 'receiving',
    }),
    putChunk: async (_p, photoId, offset, bytes) => {
      log.offsets.push(offset);
      if (offset !== held.received) {
        throw new ApiClientError('CONFLICT', 409, {
          photoId,
          sizeBytes: 10,
          receivedBytes: held.received,
          state: 'receiving',
        });
      }
      if (log.offsets.length === (options.chunkChunks ?? 99) && !held.cut) {
        held.cut = true;
        throw new ApiClientError('NETWORK', 0);
      }
      held.received += bytes.length;
      return {
        photoId,
        sizeBytes: 10,
        receivedBytes: held.received,
        state: held.received >= 10 ? 'stored' : 'receiving',
      };
    },
  };
  return { transport, log, held };
}

describe('runEntry', () => {
  it('pushes, uploads every photo and only then removes the entry', async () => {
    const store = createMemoryOutbox();
    const first = entry();
    await store.put(first);
    const { transport, log } = server();
    const outcome = await runEntry(first, { transport, store, chunkBytes: 4 });
    expect(outcome.kind).toBe('done');
    expect(log.offsets).toEqual([0, 4, 8]);
    expect(await store.list('u1', 'p1')).toEqual([]);
  });

  it('keeps the entry after a network failure on the push and retries with the SAME clientOpId', async () => {
    const store = createMemoryOutbox();
    const first = entry();
    await store.put(first);
    const { transport, log } = server({ pushFail: 1 });
    expect(await runEntry(first, { transport, store })).toEqual({
      kind: 'waiting',
      reason: 'network',
    });
    const [kept] = await store.list('u1', 'p1');
    expect(kept?.applied).toBe(false);
    expect(kept?.lastError).toBe('network');
    expect((await runEntry(must(kept), { transport, store })).kind).toBe('done');
    expect(new Set(log.pushIds)).toEqual(new Set([OP_ID]));
    expect(log.pushes).toBe(2);
  });

  it('after a push that was applied but a cut upload, the entry is applied and resumes from the server offset', async () => {
    const store = createMemoryOutbox();
    const first = entry();
    await store.put(first);
    const { transport, log, held } = server({ chunkChunks: 2 });
    const cut = await runEntry(first, { transport, store, chunkBytes: 4 });
    expect(cut).toEqual({ kind: 'waiting', reason: 'network' });
    const [kept] = await store.list('u1', 'p1');
    expect(kept?.applied).toBe(true);
    expect(held.received).toBe(4);
    log.offsets.length = 0;
    // A retry does not push again: the entry is applied; the upload goes on from byte 4.
    const pushesBefore = log.pushes;
    const done = await runEntry(must(kept), { transport, store, chunkBytes: 4 });
    expect(done.kind).toBe('done');
    expect(log.pushes).toBe(pushesBefore);
    expect(log.offsets[0]).toBe(4);
  });

  it('counts a duplicate as success', async () => {
    const store = createMemoryOutbox();
    const first = entry();
    await store.put(first);
    const { transport } = server();
    await transport.push('p1', { deviceId: first.deviceId, asBuilt: '2', ops: [first.op] }, 'u1');
    const out = await runEntry(first, { transport, store });
    expect(out.kind).toBe('done');
  });

  it('resumes from the offset a 409 reports', async () => {
    const store = createMemoryOutbox();
    const first = entry();
    await store.put(first);
    const { transport, held, log } = server();
    held.received = 6;
    const out = await runEntry(first, { transport, store, chunkBytes: 4 });
    expect(out.kind).toBe('done');
    expect(log.offsets[0]).toBe(6);
  });

  it('removes the entry when the server refuses the operation, with its code and numbers', async () => {
    const store = createMemoryOutbox();
    const first = entry();
    await store.put(first);
    const transport: RecordingTransport = {
      ...server().transport,
      push: async () => ({
        serverTime: '2026-12-01T09:00:01.000Z',
        results: [
          {
            clientOpId: OP_ID,
            outcome: 'rejected',
            code: 'DRUM_MISMATCH',
            details: { index: '0', drumLength: '90', quantity: '100', line: '0' },
          },
        ],
      }),
    };
    // The first save: the form is still filled, so nothing is lost by removing the entry.
    const out = await runEntry(first, { transport, store, firstSave: true });
    expect(out).toMatchObject({ kind: 'rejected', code: 'DRUM_MISMATCH' });
    expect(await store.list('u1', 'p1')).toEqual([]);
    if (out.kind !== 'rejected') throw new Error('x');
    const view = describeRejection(out.code, out.details, ['row-1']);
    expect(view.materials?.lineKey).toBe('row-1');
    expect(view.message.params).toMatchObject({ drumLength: '90', quantity: '100' });
  });

  describe('a refusal met on a retry from the panel keeps the work', () => {
    const refusing = (calls: { n: number }): RecordingTransport => ({
      ...server().transport,
      push: async () => {
        calls.n += 1;
        return {
          serverTime: '2026-12-01T09:00:01.000Z',
          results: [
            {
              clientOpId: OP_ID,
              outcome: 'rejected',
              code: 'ITEM_NOT_FOUND',
              details: { a: '1' },
            },
          ],
        };
      },
    });

    it('stores the refusal on the entry, and never sends that id again', async () => {
      const store = createMemoryOutbox();
      const first = entry();
      await store.put(first);
      const calls = { n: 0 };
      const out = await runEntry(first, { transport: refusing(calls), store });
      expect(out).toMatchObject({ kind: 'rejected', code: 'ITEM_NOT_FOUND' });
      const [kept] = await store.list('u1', 'p1');
      expect(kept?.refused).toEqual({ code: 'ITEM_NOT_FOUND', details: { a: '1' } });
      expect(kept?.photos).toHaveLength(1);
      const again = await runEntry(must(kept), { transport: refusing(calls), store });
      expect(again).toMatchObject({ kind: 'rejected', code: 'ITEM_NOT_FOUND' });
      expect(calls.n).toBe(1);
    });

    it('a refused entry is not counted in the unsynced totals', () => {
      const refused = { ...entry(), refused: { code: 'ITEM_NOT_FOUND', details: {} } };
      expect(unsyncedTotals([refused], '2026-01-01T00:00:00.000Z').byItem).toEqual({});
      expect(unsyncedTotals([entry()], '2026-01-01T00:00:00.000Z').byItem).not.toEqual({});
    });
  });

  describe('a push the server cannot take at all (400, 403, 413…)', () => {
    const failing = (): RecordingTransport => ({
      ...server().transport,
      push: async () => Promise.reject(new ApiClientError('FORBIDDEN', 403)),
    });

    it('on the first save removes the entry and says it failed in the push', async () => {
      const store = createMemoryOutbox();
      const first = entry();
      await store.put(first);
      const out = await runEntry(first, { transport: failing(), store, firstSave: true });
      expect(out).toEqual({ kind: 'failed', code: 'FORBIDDEN', phase: 'push' });
      expect(await store.list('u1', 'p1')).toEqual([]);
    });

    it('on a retry keeps it as refused, like a rejection', async () => {
      const store = createMemoryOutbox();
      const first = entry();
      await store.put(first);
      const out = await runEntry(first, { transport: failing(), store });
      expect(out).toEqual({ kind: 'failed', code: 'FORBIDDEN', phase: 'push' });
      const [kept] = await store.list('u1', 'p1');
      expect(kept?.refused).toEqual({ code: 'FORBIDDEN', details: {} });
    });
  });

  describe('what discarding says', () => {
    it('is plain for an unsent entry, careful when the push was only waiting', () => {
      expect(discardKind(entry())).toBe('plain');
      expect(discardKind({ ...entry(), lastError: 'network' })).toBe('maybeReceived');
      expect(discardKind({ ...entry(), lastError: 'server' })).toBe('maybeReceived');
    });
    it('is refused for an applied entry, except one whose photo was given up', () => {
      expect(discardKind({ ...entry(), applied: true })).toBeNull();
      expect(discardKind({ ...entry(), applied: true, lastError: 'PHOTO_FAILED' })).toBe(
        'photoGivenUp',
      );
    });
  });

  it('classifies 5xx, 429 and an expired session as waiting, and 403 as failed', async () => {
    const store = createMemoryOutbox();
    const first = entry();
    const fail = (status: number, code: ConstructorParameters<typeof ApiClientError>[0]) =>
      runEntry(first, {
        store,
        transport: {
          ...server().transport,
          push: async () => Promise.reject(new ApiClientError(code, status)),
        },
      });
    expect(await fail(503, 'INTERNAL')).toEqual({ kind: 'waiting', reason: 'server' });
    expect(await fail(429, 'RATE_LIMITED' as never)).toEqual({ kind: 'waiting', reason: 'server' });
    expect(await fail(401, 'TOKEN_EXPIRED')).toEqual({ kind: 'waiting', reason: 'session' });
    expect(await fail(403, 'FORBIDDEN')).toEqual({
      kind: 'failed',
      code: 'FORBIDDEN',
      phase: 'push',
    });
  });

  it('gives a photo up after repeated checksum refusals but keeps the entry', async () => {
    const store = createMemoryOutbox();
    const first = entry();
    await store.put(first);
    const base = server().transport;
    const transport: RecordingTransport = {
      ...base,
      putChunk: async () => Promise.reject(new ApiClientError('UNSUPPORTED_FILE', 422)),
    };
    const out = await runEntry(first, { transport, store, maxChecksumFailures: 2 });
    expect(out).toEqual({ kind: 'failed', code: 'PHOTO_FAILED', phase: 'photo' });
    expect(await store.list('u1', 'p1')).toHaveLength(1);
    expect(lastErrorMessage('PHOTO_FAILED')?.key).toBe('recording.failed.photo');
  });
});

describe('the device id and the stores', () => {
  it('keeps one UUID per browser', () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    };
    const first = deviceIdOf(storage, () => '0c8fad5b-d9cb-469f-a165-70867728950a');
    expect(deviceIdOf(storage, () => 'other')).toBe(first);
    data.set(DEVICE_ID_KEY, 'garbage');
    expect(deviceIdOf(storage, () => '0c8fad5b-d9cb-469f-a165-70867728950b')).toBe(
      '0c8fad5b-d9cb-469f-a165-70867728950b',
    );
  });

  it('keeps entries per user and project', async () => {
    const store = createMemoryOutbox();
    await store.put(entry());
    await store.put({ ...entry(), id: 'other', userId: 'u2' });
    expect(await store.list('u1', 'p1')).toHaveLength(1);
    expect(await store.list('u1', 'p2')).toHaveLength(0);
    await store.remove('u1', 'p1', OP_ID);
    expect(await store.list('u1', 'p1')).toHaveLength(0);
  });

  it('fake services keep their own outbox', () => {
    expect(fakeServices().outbox).toBeDefined();
  });
});

describe('who the operation belongs to (ADR-069)', () => {
  const changed = () => new ApiClientError('CONFLICT', 409, { reason: 'SESSION_CHANGED' });

  it('sends the recording user on the push, the status and every chunk', async () => {
    const seen: Array<[string, string | undefined]> = [];
    const base = server().transport;
    const transport: RecordingTransport = {
      push: async (p, request, expectedUser) => {
        seen.push(['push', expectedUser]);
        return base.push(p, request, expectedUser);
      },
      photoStatus: async (p, photoId, expectedUser) => {
        seen.push(['status', expectedUser]);
        return base.photoStatus(p, photoId, expectedUser);
      },
      putChunk: async (p, photoId, offset, bytes, expectedUser) => {
        seen.push(['chunk', expectedUser]);
        return base.putChunk(p, photoId, offset, bytes, expectedUser);
      },
    };
    const store = createMemoryOutbox();
    const first = entry();
    await store.put(first);
    expect((await runEntry(first, { transport, store })).kind).toBe('done');
    expect(seen.map(([name]) => name)).toEqual(['push', 'status', 'chunk']);
    expect(seen.every(([, user]) => user === 'u1')).toBe(true);
  });

  it('waits (never refused) when another user signed in during the push, and keeps the entry', async () => {
    const store = createMemoryOutbox();
    const first = entry();
    await store.put(first);
    const transport: RecordingTransport = {
      ...server().transport,
      push: async () => Promise.reject(changed()),
    };
    expect(await runEntry(first, { transport, store })).toEqual({
      kind: 'waiting',
      reason: 'otherUser',
    });
    const [kept] = await store.list('u1', 'p1');
    expect(kept?.refused).toBeNull();
    expect(kept?.lastError).toBe('otherUser');
    expect(discardKind(must(kept))).toBe('maybeReceived');
    expect(lastErrorMessage('otherUser')).toEqual({ key: 'recording.wait.otherUser' });
  });

  it('keeps the first-save entry too, since the work is not refused', async () => {
    const store = createMemoryOutbox();
    const first = entry();
    await store.put(first);
    const transport: RecordingTransport = {
      ...server().transport,
      push: async () => Promise.reject(changed()),
    };
    await runEntry(first, { transport, store, firstSave: true });
    expect(await store.list('u1', 'p1')).toHaveLength(1);
  });

  it('does not read a session change on a chunk as a moved offset', async () => {
    const store = createMemoryOutbox();
    const first = entry();
    await store.put(first);
    let statusCalls = 0;
    const transport: RecordingTransport = {
      ...server().transport,
      photoStatus: async (_p, photoId) => {
        statusCalls += 1;
        return { photoId, sizeBytes: 10, receivedBytes: 0, state: 'receiving' };
      },
      putChunk: async () => Promise.reject(changed()),
    };
    expect(await runEntry(first, { transport, store })).toEqual({
      kind: 'waiting',
      reason: 'otherUser',
    });
    expect(statusCalls).toBe(1);
    const [kept] = await store.list('u1', 'p1');
    expect(kept?.applied).toBe(true);
    expect(kept?.lastError).toBe('otherUser');
  });
});
