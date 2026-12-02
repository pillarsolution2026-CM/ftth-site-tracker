import type { RecordUpdateOp, WorkType } from '@ftth/shared';

/**
 * The browser's outbox (ADR-067): before an operation is pushed it is stored here with its photo
 * bytes, so a lost connection or a closed tab never loses the work. Entries are kept per user and
 * project; an entry leaves only when the server applied the operation AND every photo is stored.
 */
export interface OutboxPhoto {
  photoId: string;
  /** The exact JPEG that was hashed and is uploaded. */
  bytes: ArrayBuffer;
  sizeBytes: number;
  stored: boolean;
}

export interface OutboxEntry {
  /** The `clientOpId` of the operation. */
  id: string;
  userId: string;
  projectId: string;
  /** The browser's device id, kept so a retry sends the same one. */
  deviceId: string;
  op: RecordUpdateOp;
  photos: OutboxPhoto[];
  /** The server applied the operation (or answered `duplicate`). */
  applied: boolean;
  updateId: string | null;
  createdAt: string;
  /** What the panel shows for this entry. */
  summary: { elementLabel: string | null; workType: WorkType; lineCount: number };
  attempts: number;
  /** The last transient failure (an error code), for the panel. */
  lastError: string | null;
  /** The drawing the recording was made on, so «open for editing» selects it again. */
  drawingId: string | null;
  /**
   * The server refused the operation (a rejection code, or an error code of a push it could not
   * take). Kept, never sent again with this id; the user opens it for editing or discards it.
   */
  refused: { code: string; details: Record<string, string> } | null;
}

export interface OutboxStore {
  list(userId: string, projectId: string): Promise<OutboxEntry[]>;
  /** Every entry of one user, in any project (the sign-out asks whether work is unsent). */
  listForUser(userId: string): Promise<OutboxEntry[]>;
  put(entry: OutboxEntry): Promise<void>;
  remove(userId: string, projectId: string, id: string): Promise<void>;
}

const keyOf = (userId: string, projectId: string, id: string): string =>
  `${userId}|${projectId}|${id}`;

export function createMemoryOutbox(): OutboxStore {
  const entries = new Map<string, OutboxEntry>();
  return {
    list: async (userId, projectId) =>
      [...entries.values()]
        .filter((entry) => entry.userId === userId && entry.projectId === projectId)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .map((entry) => structuredClone(entry)),
    listForUser: async (userId) =>
      [...entries.values()]
        .filter((entry) => entry.userId === userId)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .map((entry) => structuredClone(entry)),
    put: async (entry) => {
      entries.set(keyOf(entry.userId, entry.projectId, entry.id), structuredClone(entry));
    },
    remove: async (userId, projectId, id) => {
      entries.delete(keyOf(userId, projectId, id));
    },
  };
}

export const OUTBOX_DB_NAME = 'ftth-recording-outbox';
const STORE = 'entries';

/** Stored form: the entry and its key (the plain IndexedDB API, no library). */
interface StoredEntry extends OutboxEntry {
  key: string;
}

function withoutKey(stored: StoredEntry): OutboxEntry {
  const copy: Partial<StoredEntry> = { ...stored };
  delete copy.key;
  return copy as OutboxEntry;
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

/**
 * The keys are `user|project|id`, so the entries of one user (or one user and project) are one
 * contiguous key range: a read never loads the photos of anybody else. (`|` and U+FFFF never
 * occur inside a UUID, so a user whose id starts like another one is not in the range.)
 */
const prefixRange = (prefix: string): IDBKeyRange => IDBKeyRange.bound(prefix, `${prefix}\uffff`);

/** The outbox over IndexedDB; `factory` is injectable for tests. */
export function createIndexedDbOutbox(factory: IDBFactory): OutboxStore {
  let opened: Promise<IDBDatabase> | null = null;
  const open = (): Promise<IDBDatabase> => {
    opened ??= new Promise<IDBDatabase>((resolve, reject) => {
      const req = factory.open(OUTBOX_DB_NAME, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore(STORE, { keyPath: 'key' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        opened = null;
        reject(req.error ?? new Error('IndexedDB open failed'));
      };
    });
    return opened;
  };
  const readRange = async (db: IDBDatabase, prefix: string): Promise<OutboxEntry[]> => {
    const all = await request<StoredEntry[]>(
      db.transaction(STORE, 'readonly').objectStore(STORE).getAll(prefixRange(prefix)),
    );
    return all.sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(withoutKey);
  };
  return {
    async list(userId, projectId) {
      return readRange(await open(), `${userId}|${projectId}|`);
    },
    async listForUser(userId) {
      return readRange(await open(), `${userId}|`);
    },
    async put(entry) {
      const db = await open();
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put({ ...entry, key: keyOf(entry.userId, entry.projectId, entry.id) });
      await transactionDone(tx);
    },
    async remove(userId, projectId, id) {
      const db = await open();
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(keyOf(userId, projectId, id));
      await transactionDone(tx);
    },
  };
}

/** The outbox of this browser, or null when it has no IndexedDB (private modes, old browsers). */
export function browserOutbox(): OutboxStore | null {
  if (typeof indexedDB === 'undefined') return null;
  return createIndexedDbOutbox(indexedDB);
}

// ---------- the device id ----------

export const DEVICE_ID_KEY = 'ftth.recording.deviceId';

/** A UUID kept in localStorage: this browser is one device for the server. */
export function deviceIdOf(storage: Pick<Storage, 'getItem' | 'setItem'>, uuid: () => string) {
  const known = storage.getItem(DEVICE_ID_KEY);
  if (known && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(known)) {
    return known;
  }
  const fresh = uuid();
  storage.setItem(DEVICE_ID_KEY, fresh);
  return fresh;
}
