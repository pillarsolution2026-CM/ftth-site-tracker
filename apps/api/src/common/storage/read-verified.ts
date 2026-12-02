import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { Logger } from '@nestjs/common';
import { AppError } from '../app-error.js';
import type { ObjectStorage } from '../object-storage.port.js';

const logger = new Logger('ObjectStorage');

/** Frozen files up to this size are checked against their sha256 when they are read (ADR-069). */
export const VERIFY_MAX_BYTES = 50 * 1024 * 1024;

export interface StoredFileRef {
  storageKey: string;
  sizeBytes: number;
  sha256: string;
}

/**
 * The bytes of a frozen file (a template, a certificate document, a contractor PDF), checked
 * against the sha256 recorded when it was stored. A mismatch is logged and answered with a plain
 * 500: the file is never served. Larger files are returned unchecked.
 */
export async function readVerified(storage: ObjectStorage, file: StoredFileRef): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of await storage.get(file.storageKey)) {
    chunks.push(Buffer.from(chunk as Uint8Array));
  }
  const bytes = Buffer.concat(chunks);
  if (file.sizeBytes <= VERIFY_MAX_BYTES) {
    const actual = createHash('sha256').update(bytes).digest('hex');
    if (actual !== file.sha256 || bytes.length !== file.sizeBytes) {
      logger.error(
        `Stored file ${file.storageKey} does not match its sha256 (expected ${file.sha256}, found ${actual})`,
      );
      throw new AppError('INTERNAL', 'The stored file failed its integrity check');
    }
  }
  return bytes;
}

/** Same check, for a download: the verified bytes as a stream. Large files stream as they are. */
export async function verifiedStream(
  storage: ObjectStorage,
  file: StoredFileRef,
): Promise<Readable> {
  if (file.sizeBytes > VERIFY_MAX_BYTES) return storage.get(file.storageKey);
  return Readable.from([await readVerified(storage, file)]);
}
