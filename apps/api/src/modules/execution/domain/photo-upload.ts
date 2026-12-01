/** JPEG: starts with SOI + marker (FF D8 FF) and ends with EOI (FF D9). */
export function looksLikeJpeg(bytes: Uint8Array): boolean {
  const n = bytes.length;
  return (
    n >= 4 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff &&
    bytes[n - 2] === 0xff &&
    bytes[n - 1] === 0xd9
  );
}

/** A photo side above this is refused (ADR-069): the phone sends at most 1600 px. */
export const PHOTO_MAX_SIDE_PX = 4096;

const STANDALONE_MARKERS = new Set([0x01, 0xd8, 0xd0, 0xd1, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7]);

/**
 * The size the JPEG declares in its first start-of-frame segment, or null when no such segment
 * is found before the scan data. Reads segment headers only, one pass, no decoding.
 */
export function jpegDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  let at = 2; // after SOI
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) return null;
    while (bytes[at + 1] === 0xff) at += 1; // fill bytes
    const marker = bytes[at + 1] ?? 0;
    at += 2;
    if (STANDALONE_MARKERS.has(marker)) continue;
    if (marker === 0xda || marker === 0xd9) return null; // scan data / end: no frame header
    const length = ((bytes[at] ?? 0) << 8) | (bytes[at + 1] ?? 0);
    const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isFrame) {
      if (length < 8 || at + 7 > bytes.length) return null;
      return {
        height: ((bytes[at + 3] ?? 0) << 8) | (bytes[at + 4] ?? 0),
        width: ((bytes[at + 5] ?? 0) << 8) | (bytes[at + 6] ?? 0),
      };
    }
    if (length < 2) return null;
    at += length;
  }
  return null;
}

/**
 * False only when the JPEG declares a side above the limit. A file without a readable frame
 * header is not refused here (the checksum and the JPEG signature are already checked).
 */
export function jpegWithinLimits(bytes: Uint8Array, maxSide: number = PHOTO_MAX_SIDE_PX): boolean {
  const size = jpegDimensions(bytes);
  return size === null || (size.width <= maxSide && size.height <= maxSide);
}

export type ChunkDecision =
  | { kind: 'append'; receivedAfter: number; complete: boolean }
  | { kind: 'offset_mismatch' }
  | { kind: 'too_large' }
  | { kind: 'empty' };

/** Decides what to do with a chunk at `offset` of `length` bytes for a photo of `sizeBytes`. */
export function decideChunk(input: {
  sizeBytes: number;
  receivedBytes: number;
  offset: number;
  length: number;
}): ChunkDecision {
  if (input.offset !== input.receivedBytes) return { kind: 'offset_mismatch' };
  if (input.length === 0) return { kind: 'empty' };
  const receivedAfter = input.receivedBytes + input.length;
  if (receivedAfter > input.sizeBytes) return { kind: 'too_large' };
  return { kind: 'append', receivedAfter, complete: receivedAfter === input.sizeBytes };
}
