import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createIndexedDbOutbox,
  createMemoryOutbox,
  type OutboxEntry,
  type OutboxStore,
} from './outbox';

/**
 * A tiny IndexedDB: one store keyed by `key`, `getAll` with or without a key range. It records
 * the ranges asked for, so the test can tell a read of one user from a read of everything.
 */
interface Range {
  lower: string;
  upper: string;
}
function fakeIndexedDb() {
  const rows = new Map<string, unknown>();
  const asked: Array<Range | undefined> = [];
  const store = {
    put: (value: { key: string }) => {
      rows.set(value.key, structuredClone(value));
    },
    delete: (key: string) => {
      rows.delete(key);
    },
    getAll: (range?: Range) => {
      asked.push(range);
      const keys = [...rows.keys()].sort();
      const inRange = range ? keys.filter((k) => k >= range.lower && k <= range.upper) : keys;
      return succeed(inRange.map((k) => structuredClone(rows.get(k))));
    },
  };
  function succeed<T>(result: T): IDBRequest<T> {
    const req = {
      result,
      onsuccess: null as null | (() => void),
      onerror: null,
    } as unknown as IDBRequest<T> & { onsuccess: null | (() => void) };
    queueMicrotask(() => req.onsuccess?.());
    return req;
  }
  const db = {
    objectStoreNames: { contains: () => true },
    createObjectStore: () => store,
    transaction: () => {
      const tx = {
        oncomplete: null as null | (() => void),
        onerror: null,
        onabort: null,
        objectStore: () => store,
      };
      queueMicrotask(() => queueMicrotask(() => tx.oncomplete?.()));
      return tx;
    },
  };
  const factory = {
    open: () => {
      const req = {
        result: db,
        onupgradeneeded: null as null | (() => void),
        onsuccess: null as null | (() => void),
        onerror: null,
      };
      queueMicrotask(() => {
        req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req;
    },
  } as unknown as IDBFactory;
  return { factory, asked, rows };
}

function entry(userId: string, projectId: string, id: string, createdAt: string): OutboxEntry {
  return {
    id,
    userId,
    projectId,
    deviceId: 'd',
    op: {} as OutboxEntry['op'],
    photos: [],
    applied: false,
    updateId: null,
    createdAt,
    summary: { elementLabel: null, workType: 'civil', lineCount: 1 },
    attempts: 0,
    drawingId: null,
    refused: null,
    lastError: null,
  };
}

async function fill(store: OutboxStore) {
  await store.put(entry('u1', 'p1', 'a', '2026-12-01T09:00:00.000Z'));
  await store.put(entry('u1', 'p1', 'b', '2026-12-01T08:00:00.000Z'));
  await store.put(entry('u1', 'p2', 'c', '2026-12-01T10:00:00.000Z'));
  await store.put(entry('u10', 'p1', 'd', '2026-12-01T10:00:00.000Z'));
  await store.put(entry('u2', 'p1', 'e', '2026-12-01T10:00:00.000Z'));
}

beforeEach(() => {
  vi.stubGlobal('IDBKeyRange', {
    bound: (lower: string, upper: string): Range => ({ lower, upper }),
  });
});
afterEach(() => vi.unstubAllGlobals());

describe.each([
  ['memory', () => ({ store: createMemoryOutbox(), asked: [] as Array<Range | undefined> })],
  [
    'IndexedDB',
    () => {
      const fake = fakeIndexedDb();
      return { store: createIndexedDbOutbox(fake.factory), asked: fake.asked };
    },
  ],
])('the %s outbox lists by user', (_name, make) => {
  it('lists the entries of one user and project, oldest first', async () => {
    const { store } = make();
    await fill(store);
    expect((await store.list('u1', 'p1')).map((e) => e.id)).toEqual(['b', 'a']);
    expect((await store.list('u1', 'p2')).map((e) => e.id)).toEqual(['c']);
  });

  it('lists every entry of one user, never those of a user whose id starts the same', async () => {
    const { store } = make();
    await fill(store);
    expect((await store.listForUser('u1')).map((e) => e.id).sort()).toEqual(['a', 'b', 'c']);
    expect((await store.listForUser('u10')).map((e) => e.id)).toEqual(['d']);
    expect(await store.listForUser('nobody')).toEqual([]);
  });
});

describe('the IndexedDB outbox reads by key range, not everything', () => {
  it('asks for a range on every list', async () => {
    const fake = fakeIndexedDb();
    const store = createIndexedDbOutbox(fake.factory);
    await fill(store);
    await store.list('u1', 'p1');
    await store.listForUser('u1');
    expect(fake.asked).toHaveLength(2);
    expect(fake.asked.every((range) => range !== undefined)).toBe(true);
  });

  it('keeps entries stored before (the key format is unchanged)', async () => {
    const fake = fakeIndexedDb();
    fake.rows.set('u1|p1|old', {
      ...entry('u1', 'p1', 'old', '2026-01-01T00:00:00.000Z'),
      key: 'u1|p1|old',
    });
    const store = createIndexedDbOutbox(fake.factory);
    expect((await store.list('u1', 'p1')).map((e) => e.id)).toEqual(['old']);
  });
});
