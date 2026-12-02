import { idbStore } from '../web/idb';

/**
 * The web twin of the document directory (ADR-072): texts (sealed caches) and photo bytes live in
 * IndexedDB. A photo's `fileUri` is `idb-file:<name>`. Same exports as `files.ts`; the ones built
 * on expo-file-system objects are not used on the web and refuse loudly.
 */
const PREFIX = 'idb-file:';
const store = () => idbStore('files');

export const webFileUri = (name: string): string => `${PREFIX}${name}`;

const nameOf = (uri: string): string => {
  if (!uri.startsWith(PREFIX)) throw new Error(`Not a web file: ${uri}`);
  return uri.slice(PREFIX.length);
};

/** Stores bytes under a name; returns its `fileUri`. */
export async function writeFileBytes(name: string, bytes: Uint8Array): Promise<string> {
  await store().set(name, bytes);
  return webFileUri(name);
}

export async function readFileBytes(uri: string): Promise<Uint8Array> {
  const value = await store().get<Uint8Array | ArrayBuffer>(nameOf(uri));
  if (!value) throw new Error(`Missing web file: ${uri}`);
  return value instanceof Uint8Array ? value : new Uint8Array(value);
}

export function deleteFile(uri: string): void {
  void store().delete(nameOf(uri));
}

export function photoFile(): never {
  throw new Error('photoFile is native only; the web stores photos with writeFileBytes');
}

export function fileSize(): never {
  throw new Error('fileSize is native only');
}

export async function readText(name: string): Promise<string | null> {
  const value = await store().get<string>(`text/${name}`);
  return typeof value === 'string' ? value : null;
}

export async function writeText(name: string, text: string): Promise<void> {
  await store().set(`text/${name}`, text);
}

export async function deleteText(name: string): Promise<void> {
  await store().delete(`text/${name}`);
}
