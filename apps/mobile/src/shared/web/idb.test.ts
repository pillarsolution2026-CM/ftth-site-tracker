import { IDBFactory } from 'fake-indexeddb';
import { idbStore } from './idb';

describe('idbStore (ADR-072)', () => {
  it('keeps strings and bytes per store, and forgets a deleted key', async () => {
    const factory = new IDBFactory();
    const secure = idbStore('secure', factory);
    const files = idbStore('files', factory);
    await secure.set('k', 'v');
    await files.set('k', new Uint8Array([1, 2, 3]));
    expect(await secure.get('k')).toBe('v');
    expect(Array.from((await files.get<Uint8Array>('k')) ?? [])).toEqual([1, 2, 3]);
    await secure.delete('k');
    expect(await secure.get('k')).toBeUndefined();
    expect(await files.get('k')).toBeDefined();
  });

  it('keeps the values for the next open of the app (same browser)', async () => {
    const factory = new IDBFactory();
    await idbStore('secure', factory).set('token', 'abc');
    expect(await idbStore('secure', factory).get('token')).toBe('abc');
  });
});
