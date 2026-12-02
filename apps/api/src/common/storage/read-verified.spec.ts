import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { InMemoryObjectStorage } from '../testing/in-memory-object-storage.js';
import { readVerified, verifiedStream } from './read-verified.js';

const sha = (text: string) => createHash('sha256').update(text).digest('hex');

async function storeFile(text: string) {
  const storage = new InMemoryObjectStorage();
  await storage.put('a/b', Readable.from([Buffer.from(text)]), {
    contentType: 'application/pdf',
    maxBytes: 1000,
  });
  return storage;
}

describe('readVerified', () => {
  it('returns the bytes when the sha256 and the size match', async () => {
    const storage = await storeFile('hello');
    const file = { storageKey: 'a/b', sizeBytes: 5, sha256: sha('hello') };
    expect((await readVerified(storage, file)).toString()).toBe('hello');
    const chunks: Buffer[] = [];
    for await (const chunk of await verifiedStream(storage, file)) chunks.push(chunk as Buffer);
    expect(Buffer.concat(chunks).toString()).toBe('hello');
  });

  it('refuses a file whose bytes changed, with a plain 500', async () => {
    const storage = await storeFile('tampered');
    const file = { storageKey: 'a/b', sizeBytes: 8, sha256: sha('original') };
    await expect(readVerified(storage, file)).rejects.toMatchObject({
      code: 'INTERNAL',
      httpStatus: 500,
    });
    await expect(verifiedStream(storage, file)).rejects.toMatchObject({ code: 'INTERNAL' });
  });

  it('refuses a file of another size', async () => {
    const storage = await storeFile('hello');
    await expect(
      readVerified(storage, { storageKey: 'a/b', sizeBytes: 9, sha256: sha('hello') }),
    ).rejects.toMatchObject({ code: 'INTERNAL' });
  });
});
