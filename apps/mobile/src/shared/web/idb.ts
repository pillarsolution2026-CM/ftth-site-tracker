/**
 * A tiny promise wrapper over one IndexedDB database of the web build (ADR-072). The phone keeps
 * the same things in the OS keystore and the document directory; the browser has only IndexedDB.
 * Used by the `*.web.ts` twins only; plain TypeScript so the tests can run it on a fake IndexedDB.
 */
export interface KeyValueStore {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
}

const DB_NAME = 'ftth_field_store';
const DB_VERSION = 1;
export type StoreName = 'secure' | 'files';
const STORES: StoreName[] = ['secure', 'files'];

const opened = new WeakMap<IDBFactory, Promise<IDBDatabase>>();

function open(factory: IDBFactory): Promise<IDBDatabase> {
  let db = opened.get(factory);
  if (!db) {
    db = new Promise<IDBDatabase>((resolve, reject) => {
      const request = factory.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        for (const name of STORES) {
          if (!request.result.objectStoreNames.contains(name))
            request.result.createObjectStore(name);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'));
    });
    // A failed open is not cached, so the next call tries again.
    db.catch(() => opened.delete(factory));
    opened.set(factory, db);
  }
  return db;
}

function run<T>(
  factory: IDBFactory,
  store: StoreName,
  mode: IDBTransactionMode,
  action: (objectStore: IDBObjectStore) => IDBRequest,
): Promise<T> {
  return open(factory).then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(store, mode);
        const request = action(transaction.objectStore(store));
        // Resolve when the write is durable, not when the request returns.
        transaction.oncomplete = () => resolve(request.result as T);
        transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB failed'));
        transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB aborted'));
      }),
  );
}

export function idbStore(
  store: StoreName,
  factory: IDBFactory = globalThis.indexedDB,
): KeyValueStore {
  return {
    get: <T>(key: string) => run<T | undefined>(factory, store, 'readonly', (s) => s.get(key)),
    set: (key, value) =>
      run<unknown>(factory, store, 'readwrite', (s) => s.put(value, key)).then(() => undefined),
    delete: (key) =>
      run<unknown>(factory, store, 'readwrite', (s) => s.delete(key)).then(() => undefined),
  };
}
