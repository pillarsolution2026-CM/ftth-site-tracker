import { inflateRawSync } from 'node:zlib';

const END_OF_CENTRAL_DIRECTORY = 0x06054b50;
const CENTRAL_FILE_HEADER = 0x02014b50;
const LOCAL_FILE_HEADER = 0x04034b50;
/** One unpacked entry may not pass this (ADR-069); callers hold archives that were already checked. */
const MAX_ENTRY_BYTES = 30 * 1024 * 1024;
const MAX_ENTRIES = 2_000;

/**
 * The entries of a zip archive (an .xlsx package) whose names pass `wanted`, decompressed. Reads
 * the central directory only: stored and deflated entries, no zip64 (an .xlsx of a few MB never
 * needs it). Throws on a damaged archive.
 */
export function readZipEntries(
  archive: Buffer,
  wanted: (name: string) => boolean = () => true,
): Map<string, Buffer> {
  let end = -1;
  for (let at = archive.length - 22; at >= Math.max(0, archive.length - 22 - 0xffff); at -= 1) {
    if (archive.readUInt32LE(at) === END_OF_CENTRAL_DIRECTORY) {
      end = at;
      break;
    }
  }
  if (end < 0) throw new Error('not a zip archive');
  const count = archive.readUInt16LE(end + 10);
  if (count > MAX_ENTRIES) throw new Error('too many zip entries');
  let at = archive.readUInt32LE(end + 16);
  const entries = new Map<string, Buffer>();
  for (let index = 0; index < count; index += 1) {
    if (archive.readUInt32LE(at) !== CENTRAL_FILE_HEADER) throw new Error('damaged zip directory');
    const method = archive.readUInt16LE(at + 10);
    const compressedSize = archive.readUInt32LE(at + 20);
    const nameLength = archive.readUInt16LE(at + 28);
    const extraLength = archive.readUInt16LE(at + 30);
    const commentLength = archive.readUInt16LE(at + 32);
    const localOffset = archive.readUInt32LE(at + 42);
    const name = archive.toString('utf8', at + 46, at + 46 + nameLength);
    at += 46 + nameLength + extraLength + commentLength;
    if (!wanted(name)) continue;
    if (archive.readUInt32LE(localOffset) !== LOCAL_FILE_HEADER)
      throw new Error('damaged zip entry');
    const dataStart =
      localOffset +
      30 +
      archive.readUInt16LE(localOffset + 26) +
      archive.readUInt16LE(localOffset + 28);
    const data = archive.subarray(dataStart, dataStart + compressedSize);
    if (method === 0) entries.set(name, Buffer.from(data));
    else if (method === 8)
      entries.set(name, inflateRawSync(data, { maxOutputLength: MAX_ENTRY_BYTES }));
    else throw new Error(`unsupported zip compression ${method}`);
  }
  return entries;
}
