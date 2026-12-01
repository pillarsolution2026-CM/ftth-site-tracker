import JSZip from 'jszip';
import { createInflateRaw } from 'node:zlib';
import type { UnsafeFileReason } from '@ftth/shared';

/** A package that is refused before anything reads it (ADR-069). `reason` goes to `details.reason`. */
export class UnsafeFileError extends Error {
  constructor(
    readonly reason: UnsafeFileReason,
    message: string,
  ) {
    super(message);
    this.name = 'UnsafeFileError';
  }
}

export interface ZipLimits {
  maxEntries: number;
  maxEntryBytes: number;
  maxTotalBytes: number;
}

/** Office packages: a real workbook or Word file has tens of entries and a few MB inflated. */
export const OFFICE_ZIP_LIMITS: ZipLimits = {
  maxEntries: 2_000,
  maxEntryBytes: 30 * 1024 * 1024,
  maxTotalBytes: 80 * 1024 * 1024,
};

const EOCD = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
const ZIP64_LOCATOR = 0x07064b50;
const CENTRAL_FILE_HEADER = 0x02014b50;
const LOCAL_FILE_HEADER = 0x04034b50;

export interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localOffset: number;
}

const tooComplex = (message: string) => new UnsafeFileError('FILE_TOO_COMPLEX', message);

/**
 * The central directory of an archive, validated: no zip64, no encryption, no duplicate or
 * path-like names, at most `maxEntries` entries. Throws a plain Error for a damaged archive.
 */
export function listZipEntries(archive: Buffer, limits: ZipLimits): ZipEntry[] {
  const tail = Math.max(0, archive.length - 22 - 0xffff);
  const found = archive.subarray(tail).lastIndexOf(EOCD);
  if (found < 0) throw new Error('not a zip archive');
  const end = tail + found;
  if (end + 22 > archive.length) throw new Error('damaged zip archive');
  if (end >= 20 && archive.readUInt32LE(end - 20) === ZIP64_LOCATOR) {
    throw tooComplex('zip64 packages are not supported');
  }
  const diskNumber = archive.readUInt16LE(end + 4);
  const centralDisk = archive.readUInt16LE(end + 6);
  const count = archive.readUInt16LE(end + 10);
  const centralSize = archive.readUInt32LE(end + 12);
  let at = archive.readUInt32LE(end + 16);
  if (count === 0xffff || centralSize === 0xffffffff || at === 0xffffffff) {
    throw tooComplex('zip64 packages are not supported');
  }
  if (diskNumber !== 0 || centralDisk !== 0) throw new Error('multi-disk zip');
  if (count > limits.maxEntries)
    throw tooComplex(`the package has more than ${limits.maxEntries} entries`);
  if (at + centralSize > end) throw new Error('damaged zip directory');

  const entries: ZipEntry[] = [];
  const names = new Set<string>();
  for (let index = 0; index < count; index += 1) {
    if (at + 46 > archive.length || archive.readUInt32LE(at) !== CENTRAL_FILE_HEADER) {
      throw new Error('damaged zip directory');
    }
    const flags = archive.readUInt16LE(at + 8);
    const method = archive.readUInt16LE(at + 10);
    const compressedSize = archive.readUInt32LE(at + 20);
    const uncompressedSize = archive.readUInt32LE(at + 24);
    const nameLength = archive.readUInt16LE(at + 28);
    const extraLength = archive.readUInt16LE(at + 30);
    const commentLength = archive.readUInt16LE(at + 32);
    const localOffset = archive.readUInt32LE(at + 42);
    if (at + 46 + nameLength > archive.length) throw new Error('damaged zip directory');
    const name = archive.toString('utf8', at + 46, at + 46 + nameLength);
    at += 46 + nameLength + extraLength + commentLength;
    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff) {
      throw tooComplex('zip64 packages are not supported');
    }
    if ((flags & 0x1) !== 0 || (flags & 0x40) !== 0) throw tooComplex('the package is encrypted');
    if (method !== 0 && method !== 8) throw new Error(`unsupported zip compression ${method}`);
    if (name.includes('\\') || name.startsWith('/') || name.split('/').includes('..')) {
      throw tooComplex('the package has an entry with an unsafe name');
    }
    const key = name.toLowerCase();
    if (names.has(key)) throw tooComplex('the package has two entries with the same name');
    names.add(key);
    if (uncompressedSize > limits.maxEntryBytes) {
      throw tooComplex('an entry of the package is too large');
    }
    entries.push({ name, method, compressedSize, uncompressedSize, localOffset });
  }
  if (at > end) throw new Error('damaged zip directory');
  return entries;
}

function dataOf(archive: Buffer, entry: ZipEntry): Buffer {
  const { localOffset } = entry;
  if (
    localOffset + 30 > archive.length ||
    archive.readUInt32LE(localOffset) !== LOCAL_FILE_HEADER
  ) {
    throw new Error('damaged zip entry');
  }
  const start =
    localOffset +
    30 +
    archive.readUInt16LE(localOffset + 26) +
    archive.readUInt16LE(localOffset + 28);
  if (start + entry.compressedSize > archive.length) throw new Error('damaged zip entry');
  return archive.subarray(start, start + entry.compressedSize);
}

/**
 * Inflates counting the bytes actually produced (the sizes in the directory are the file's own
 * claim), and stops the moment `maxBytes` is passed. Async: a hostile stream cannot hold the loop.
 */
export function inflateBounded(data: Buffer, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const inflater = createInflateRaw({ chunkSize: 64 * 1024 });
    const chunks: Buffer[] = [];
    let produced = 0;
    inflater.on('data', (chunk: Buffer) => {
      produced += chunk.length;
      if (produced > maxBytes) {
        inflater.destroy();
        chunks.length = 0;
        reject(tooComplex('an entry of the package is too large when unpacked'));
        return;
      }
      chunks.push(chunk);
    });
    inflater.on('end', () => resolve(Buffer.concat(chunks)));
    inflater.on('error', () => reject(new Error('damaged zip entry')));
    inflater.end(data);
  });
}

/** Every file entry of the archive, unpacked within the budgets (entries, per entry, total). */
export async function readSafeZip(
  archive: Buffer,
  limits: ZipLimits = OFFICE_ZIP_LIMITS,
): Promise<Map<string, Buffer>> {
  const files = new Map<string, Buffer>();
  let total = 0;
  for (const entry of listZipEntries(archive, limits)) {
    if (entry.name.endsWith('/')) continue;
    const raw = dataOf(archive, entry);
    const data =
      entry.method === 0
        ? Buffer.from(raw)
        : await inflateBounded(raw, Math.min(limits.maxEntryBytes, limits.maxTotalBytes - total));
    if (entry.method === 0 && data.length > limits.maxEntryBytes) {
      throw tooComplex('an entry of the package is too large');
    }
    total += data.length;
    if (total > limits.maxTotalBytes) throw tooComplex('the package is too large when unpacked');
    files.set(entry.name, data);
  }
  return files;
}

/** A stored (uncompressed) archive of exactly these entries: what the readers are given. */
export async function writeStoredZip(
  files: Map<string, Buffer>,
  compression: 'STORE' | 'DEFLATE' = 'STORE',
): Promise<Buffer> {
  const zip = new JSZip();
  for (const [name, data] of files) {
    zip.file(name, data, {
      binary: true,
      createFolders: false,
      date: new Date(Date.UTC(2000, 0, 1)),
    });
  }
  return zip.generateAsync({ type: 'nodebuffer', compression });
}

export const yieldToLoop = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
