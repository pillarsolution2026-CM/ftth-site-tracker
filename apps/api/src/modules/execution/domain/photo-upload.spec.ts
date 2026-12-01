import { describe, expect, it } from 'vitest';
import { jpegDimensions, jpegWithinLimits } from './photo-upload.js';

/** SOI, an APP0 segment, a SOF0 frame of the given size, SOS, EOI. */
function jpeg(width: number, height: number): Uint8Array {
  return Uint8Array.from([
    ...[0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46],
    ...[0xff, 0xc0, 0x00, 0x0b, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff],
    ...[0x01, 0x01, 0x11, 0x00],
    ...[0xff, 0xda, 0x00, 0x02, 0x00, 0xff, 0xd9],
  ]);
}

describe('jpegDimensions / jpegWithinLimits', () => {
  it('reads the size from the frame header', () => {
    expect(jpegDimensions(jpeg(1600, 1200))).toEqual({ width: 1600, height: 1200 });
  });

  it('accepts the sizes the phone sends and refuses a side above 4096 px', () => {
    expect(jpegWithinLimits(jpeg(1600, 1200))).toBe(true);
    expect(jpegWithinLimits(jpeg(4096, 4096))).toBe(true);
    expect(jpegWithinLimits(jpeg(4097, 100))).toBe(false);
    expect(jpegWithinLimits(jpeg(100, 40000))).toBe(false);
  });

  it('does not refuse a file with no frame header (the fixtures of the other suites)', () => {
    const bare = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
    expect(jpegDimensions(bare)).toBeNull();
    expect(jpegWithinLimits(bare)).toBe(true);
  });

  it('stops on garbage instead of looping', () => {
    const garbage = Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 0x00, 0x00]);
    expect(jpegDimensions(garbage)).toBeNull();
  });
});
