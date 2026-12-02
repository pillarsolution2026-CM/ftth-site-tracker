import 'fake-indexeddb/auto';
import {
  deleteFile,
  deleteText,
  photoFile,
  readFileBytes,
  readText,
  writeFileBytes,
  writeText,
} from './files.web';

describe('files on the web (ADR-072)', () => {
  it('stores photo bytes under an idb-file uri and reads them back', async () => {
    const uri = await writeFileBytes('photos/p1.sealed', new Uint8Array([9, 8, 7]));
    expect(uri).toBe('idb-file:photos/p1.sealed');
    expect(Array.from(await readFileBytes(uri))).toEqual([9, 8, 7]);
  });

  it('refuses a missing file and a uri that is not a web file', async () => {
    await expect(readFileBytes('idb-file:photos/none.sealed')).rejects.toThrow('Missing web file');
    await expect(readFileBytes('file:///data/p.sealed')).rejects.toThrow('Not a web file');
  });

  it('deletes a photo', async () => {
    const uri = await writeFileBytes('photos/p2.sealed', new Uint8Array([1]));
    deleteFile(uri);
    await new Promise((resolve) => setTimeout(resolve, 20));
    await expect(readFileBytes(uri)).rejects.toThrow('Missing web file');
  });

  it('keeps sealed texts apart from photos and deletes them', async () => {
    await writeText('bundle.json', 'v1:sealed');
    expect(await readText('bundle.json')).toBe('v1:sealed');
    await deleteText('bundle.json');
    expect(await readText('bundle.json')).toBeNull();
  });

  it('has no phone file objects', () => {
    expect(() => photoFile()).toThrow('native only');
  });
});
