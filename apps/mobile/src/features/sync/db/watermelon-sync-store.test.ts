import LokiJSAdapter from '@nozbe/watermelondb/adapters/lokijs';
import type { ExecutionUpdate, RecordUpdateOp } from '@ftth/shared';
import { SyncEngine, type SyncTransport } from '@ftth/sync';
import { testRandom } from '../../../shared/crypto/test-random';
import { createVault } from '../../../shared/crypto/vault';
import { createLocalDatabase } from './database';
import { localSchema, TABLES } from './schema';
import { upgradeStoredOp, WatermelonSyncStore } from './watermelon-sync-store';

const PROJECT = '00000000-0000-4000-8000-0000000000aa';
let counter = 0;
const uuid = () => `00000000-0000-4000-8000-${(++counter).toString().padStart(12, '0')}`;

const vault = createVault(async () => new Uint8Array(32).fill(7), testRandom);

const USER_A = '00000000-0000-4000-8000-0000000000ab';
const USER_B = '00000000-0000-4000-8000-0000000000bb';

function makeStore(files = new Map<string, Uint8Array>()) {
  const adapter = new LokiJSAdapter({
    schema: localSchema,
    useWebWorker: false,
    useIncrementalIndexedDB: false,
    dbName: `test-${uuid()}`,
  });
  const db = createLocalDatabase(adapter);
  const read = async (uri: string) => {
    const bytes = files.get(uri);
    if (!bytes) throw new Error(`no file ${uri}`);
    return bytes;
  };
  const store = new WatermelonSyncStore(db, PROJECT, USER_A, read, vault);
  const storeOf = (userId: string) => new WatermelonSyncStore(db, PROJECT, userId, read, vault);
  return { db, store, files, storeOf };
}

function op(photoId: string, size = 4): RecordUpdateOp {
  return {
    kind: 'execution_update.record',
    clientOpId: uuid(),
    capturedAt: '2026-10-30T10:00:00Z',
    payload: {
      featureId: uuid(),
      drawingId: null,
      designRevisionId: uuid(),
      workType: 'civil',
      lines: [
        {
          workOrderItemId: uuid(),
          quantity: '2',
          role: 'work',
          performer: { kind: 'self' },
          dimensions: null,
        },
      ],
      label: null,
      note: null,
      gps: null,
      photos: [
        {
          photoId,
          requirementKey: 'general',
          sha256: 'a'.repeat(64),
          sizeBytes: size,
          contentType: 'image/jpeg',
          takenAt: '2026-10-30T10:00:00Z',
          gps: null,
        },
      ],
      acknowledgedWarnings: [],
      workDate: null,
    },
  };
}

describe('WatermelonSyncStore', () => {
  it('keeps the outbox in creation order and tracks results, attempts and photos', async () => {
    const { store } = makeStore();
    const photos = [uuid(), uuid(), uuid()];
    const ops = photos.map((photoId) => op(photoId));
    for (const [i, o] of ops.entries()) {
      await store.enqueue(o, [{ photoId: photos[i] ?? '', fileUri: `file://${i}`, sizeBytes: 4 }]);
    }
    expect((await store.pendingOps(10)).map((e) => e.clientOpId)).toEqual(
      ops.map((o) => o.clientOpId),
    );
    expect((await store.pendingOps(2)).length).toBe(2);
    expect(await store.photosToUpload()).toEqual([]);

    await store.markAttemptFailed([ops[0]?.clientOpId ?? '']);
    await store.markApplied(ops[0]?.clientOpId ?? '', uuid(), '2026-12-21T09:00:00.000Z');
    await store.markRejected(ops[1]?.clientOpId ?? '', 'FEATURE_OUT_OF_SCOPE');
    const entries = await store.entries();
    expect(entries.map((e) => e.state)).toEqual(['pending', 'rejected', 'applied']);
    expect(entries[2]?.attempts).toBe(1);
    expect(entries[1]?.rejection).toBe('FEATURE_OUT_OF_SCOPE');
    // A refusal without details keeps none.
    expect(entries.map((e) => e.rejectionDetails ?? null)).toEqual([null, null, null]);
    // The server clock of the answer that applied it; nothing on the others.
    expect(entries.map((e) => e.appliedAt)).toEqual([null, null, '2026-12-21T09:00:00.000Z']);

    const toUpload = await store.photosToUpload();
    expect(toUpload.map((p) => p.photoId)).toEqual([photos[0]]);
    await store.setPhotoProgress(photos[0] ?? '', {
      uploadedBytes: 4,
      state: 'stored',
      checksumFailures: 0,
    });
    expect(await store.photosToUpload()).toEqual([]);
    expect(await store.storedPhotoUris()).toEqual(['file://0']);
    expect(await store.summary()).toEqual({
      pending: 1,
      rejected: 1,
      photosWaiting: 2,
      photosFailed: 0,
    });
  });

  it('stores the update content and server copies sealed, never as plain JSON', async () => {
    const { db, store } = makeStore();
    const photoId = uuid();
    const o = op(photoId);
    await store.enqueue(o, [{ photoId, fileUri: 'file://x', sizeBytes: 4 }]);
    const [raw] = await db.get(TABLES.outbox).query().fetch();
    const sealed = String(raw?._getRaw('op_json'));
    expect(sealed.startsWith('v1:')).toBe(true);
    expect(sealed).not.toContain(o.payload.featureId);
    expect(sealed).not.toContain('execution_update');
    // Readable again through the store.
    expect((await store.pendingOps(1))[0]?.op).toEqual(o);
  });

  // ADR-086: «في الانتظار» names the box that holds the port, after the app restarts too.
  it('keeps the details of a refusal sealed and gives them back', async () => {
    const { db, store } = makeStore();
    const photoId = uuid();
    const o = op(photoId);
    await store.enqueue(o, [{ photoId, fileUri: 'file://x', sizeBytes: 4 }]);
    const details = { line: '0', box: 'Box 1 (1-4/1)', odf: '2', cassette: '1', port: '4' };
    await store.markRejected(o.clientOpId, 'ODF_PORTS_TAKEN', details);
    const [raw] = await db.get(TABLES.outbox).query().fetch();
    const sealed = String(raw?._getRaw('rejection_details'));
    expect(sealed.startsWith('v1:')).toBe(true);
    expect(sealed).not.toContain('1-4/1');
    const [entry] = await store.entries();
    expect(entry).toMatchObject({ rejection: 'ODF_PORTS_TAKEN', rejectionDetails: details });
  });

  it("keeps each user's work apart on a shared phone", async () => {
    const { store, storeOf } = makeStore();
    const photoId = uuid();
    const o = op(photoId);
    await store.enqueue(o, [{ photoId, fileUri: 'file://a', sizeBytes: 4 }]);
    await store.markApplied(o.clientOpId, uuid());
    await store.setCursor('7');
    const other = storeOf(USER_B);
    expect(await other.pendingOps(10)).toEqual([]);
    expect(await other.entries()).toEqual([]);
    expect(await other.photosToUpload()).toEqual([]);
    expect(await other.getCursor()).toBe('0');
    await expect(other.read(photoId)).rejects.toThrow(/Unknown photo/);
    await expect(other.markApplied(o.clientOpId, uuid())).rejects.toThrow(/Unknown outbox entry/);
    expect(await other.summary()).toEqual({
      pending: 0,
      rejected: 0,
      photosWaiting: 0,
      photosFailed: 0,
    });
    // The first user finds everything again after signing back in.
    expect((await storeOf(USER_A).photosToUpload()).map((p) => p.photoId)).toEqual([photoId]);
  });

  it('refuses an operation whose photo files do not match', async () => {
    const { store } = makeStore();
    await expect(store.enqueue(op(uuid()), [])).rejects.toThrow(/do not match/);
    await expect(
      store.enqueue(op(uuid()), [{ photoId: uuid(), fileUri: 'x', sizeBytes: 1 }]),
    ).rejects.toThrow(/do not match/);
    expect(await store.pendingOps(10)).toEqual([]);
  });

  it('persists the cursor and the server copies of updates', async () => {
    const { store } = makeStore();
    expect(await store.getCursor()).toBe('0');
    await store.setCursor('42');
    await store.setCursor('43');
    expect(await store.getCursor()).toBe('43');
    await store.setLastSyncAt('2026-10-30T10:00:00.000Z');
    expect(await store.getLastSyncAt()).toBe('2026-10-30T10:00:00.000Z');

    const featureId = uuid();
    const update: ExecutionUpdate = {
      id: uuid(),
      clientOpId: uuid(),
      featureId,
      featureType: 'box',
      drawingId: null,
      designRevisionId: uuid(),
      userId: uuid(),
      deviceId: uuid(),
      workType: 'civil',
      status: 'pending',
      lines: [],
      label: null,
      note: null,
      capturedAt: '2026-10-30T10:00:00Z',
      workDate: '2026-10-30',
      receivedAt: '2026-10-30T10:00:00Z',
      gpsDistanceM: null,
      flags: [],
      reviewReason: null,
      photos: [],
    };
    await store.applyRemoteUpdates([update]);
    await store.applyRemoteUpdates([
      { ...update, status: 'rejected', reviewReason: 'صورة غير واضحة' },
    ]);
    const history = await store.remoteUpdatesFor(featureId);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ status: 'rejected', reviewReason: 'صورة غير واضحة' });
  });

  it('drives the shared sync engine end to end', async () => {
    const { store, files } = makeStore();
    const photoId = uuid();
    const bytes = Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]);
    // Photo files are sealed on the device; the store opens them for upload.
    files.set('file://p', await vault.sealBytes(bytes));
    const o = op(photoId, 4);
    await store.enqueue(o, [{ photoId, fileUri: 'file://p', sizeBytes: 4 }]);
    const received: Uint8Array[] = [];
    const transport: SyncTransport = {
      push: async (request) => ({
        serverTime: '2026-10-30T10:00:00Z',
        results: request.ops.map((x) => ({
          clientOpId: x.clientOpId,
          outcome: 'applied' as const,
          updateId: uuid(),
        })),
      }),
      changes: async () => ({
        serverTime: '2026-10-30T10:00:00Z',
        cursor: '1',
        hasMore: false,
        updates: [],
        asBuiltEdits: [],
      }),
      photoStatus: async (id) => ({
        photoId: id,
        sizeBytes: 4,
        receivedBytes: 0,
        state: 'receiving',
      }),
      putPhotoChunk: async (id, _offset, chunk) => {
        received.push(chunk);
        return { photoId: id, sizeBytes: 4, receivedBytes: 4, state: 'stored' };
      },
    };
    const engine = new SyncEngine({ store, transport, photos: store, deviceId: uuid() });
    expect(await engine.syncOnce()).toMatchObject({ outcome: 'ok', applied: 1, photosStored: 1 });
    expect(received).toEqual([bytes]);
    expect(await store.getCursor()).toBe('1');
    expect(await store.summary()).toMatchObject({ pending: 0, photosWaiting: 0 });
  });
});

describe('upgradeStoredOp (ADR-052)', () => {
  it('reads a work line saved before ADR-052 as «self» and a material line as none', () => {
    const legacy = {
      kind: 'execution_update.record',
      payload: {
        lines: [
          { workOrderItemId: 'a', quantity: '1', role: 'work' },
          { workOrderItemId: 'b', quantity: '2', role: 'material' },
          { workOrderItemId: 'c', quantity: '3', role: 'work', performer: null },
        ],
      },
    };
    expect(upgradeStoredOp(legacy)).toEqual({
      kind: 'execution_update.record',
      payload: {
        lines: [
          { workOrderItemId: 'a', quantity: '1', role: 'work', performer: { kind: 'self' } },
          { workOrderItemId: 'b', quantity: '2', role: 'material', performer: null },
          { workOrderItemId: 'c', quantity: '3', role: 'work', performer: null },
        ],
      },
    });
  });

  it('leaves other operations untouched', () => {
    const other = { kind: 'asbuilt_edit.record', payload: { x: 1 } };
    expect(upgradeStoredOp(other)).toBe(other);
  });
});
