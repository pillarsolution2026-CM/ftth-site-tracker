import { describe, expect, it } from 'vitest';
import { EXECUTION_LIMITS, PHOTO_MAX_DIMENSION_PX } from '@ftth/shared';
import { FIX, fakeCodec } from '../testing/fixtures';
import {
  GPS_FRESH_MS,
  PhotoProcessingError,
  assignKeys,
  missingPhotos,
  photoGpsFor,
  photoRequirementsOf,
  processPhoto,
  takenAtOf,
  targetSize,
  toHex,
  watermarkLines,
  type PhotoCodec,
} from './photo-model';

const NOW = new Date('2026-12-01T09:00:00.000Z');
const context = {
  now: NOW,
  gps: FIX,
  featureType: 'cabinet',
  featureCode: 'CAB-1',
  author: 'Supervisor one',
  quality: 0.8,
};
const jpeg = (lastModified = NOW.getTime()) =>
  new File([new Uint8Array([1])], 'a.jpg', { type: 'image/jpeg', lastModified });

describe('photo rules', () => {
  it('shrinks the long side to 1600 px and never upscales', () => {
    expect(targetSize(4000, 3000)).toEqual({ width: PHOTO_MAX_DIMENSION_PX, height: 1200 });
    expect(targetSize(3000, 4000)).toEqual({ width: 1200, height: PHOTO_MAX_DIMENSION_PX });
    expect(targetSize(800, 600)).toEqual({ width: 800, height: 600 });
  });

  it('burns element, time, GPS and author into the watermark', () => {
    const lines = watermarkLines({
      featureCode: 'CAB-1',
      featureType: 'cabinet',
      takenAt: new Date(2026, 11, 1, 9, 5, 7),
      gps: FIX,
      author: 'Supervisor one',
    });
    expect(lines).toEqual([
      'CABINET CAB-1',
      '2026-12-01 09:05:07',
      '29.800000, 33.000000 ±5 m',
      'Supervisor one',
    ]);
    expect(
      watermarkLines({
        featureCode: null,
        featureType: 'planning',
        takenAt: NOW,
        gps: null,
        author: 'x',
      })[2],
    ).toBe('GPS —');
  });

  it('takes the time of the file, never later than now', () => {
    expect(takenAtOf(NOW.getTime() - 3_600_000, NOW).toISOString()).toBe(
      '2026-12-01T08:00:00.000Z',
    );
    expect(takenAtOf(NOW.getTime() + 3_600_000, NOW)).toEqual(NOW);
    expect(takenAtOf(0, NOW)).toEqual(NOW);
  });

  it('keeps the browser fix only for a file not older than 5 minutes', () => {
    expect(photoGpsFor(FIX, NOW.getTime() - GPS_FRESH_MS, NOW)).toBe(FIX);
    expect(photoGpsFor(FIX, NOW.getTime() - GPS_FRESH_MS - 1, NOW)).toBeNull();
    expect(photoGpsFor(null, NOW.getTime(), NOW)).toBeNull();
  });

  it('hex of a digest', () => {
    expect(toHex(new Uint8Array([0, 15, 255]))).toBe('000fff');
  });
});

describe('processPhoto', () => {
  it('returns the exact bytes that are hashed, with the clamped time and the gps rule', async () => {
    const old = await processPhoto(jpeg(NOW.getTime() - 3_600_000), context, fakeCodec);
    expect(old.takenAt).toBe('2026-12-01T08:00:00.000Z');
    expect(old.gps).toBeNull();
    const fresh = await processPhoto(jpeg(), context, fakeCodec);
    expect(fresh.gps).toBe(FIX);
    expect(fresh.sizeBytes).toBe(fresh.bytes.byteLength);
    expect(fresh.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('passes the shrunk size, the watermark and the quality to the encoder', async () => {
    let seen: unknown[] = [];
    const codec: PhotoCodec = {
      ...fakeCodec,
      encode: async (image, size, lines, quality) => {
        seen = [size, lines.length, quality];
        return fakeCodec.encode(image, size, lines, quality);
      },
    };
    await processPhoto(jpeg(), context, codec);
    expect(seen).toEqual([{ width: 1600, height: 1200 }, 4, 0.8]);
  });

  it('refuses a file that is not an image, one that cannot be read, and one too big', async () => {
    const text = new File(['x'], 'a.txt', { type: 'text/plain' });
    await expect(processPhoto(text, context, fakeCodec)).rejects.toMatchObject({
      code: 'NOT_IMAGE',
    });
    const broken: PhotoCodec = {
      ...fakeCodec,
      decode: async () => Promise.reject(new Error('bad')),
    };
    await expect(processPhoto(jpeg(), context, broken)).rejects.toMatchObject({
      code: 'DECODE_FAILED',
    });
    const big: PhotoCodec = {
      ...fakeCodec,
      encode: async () =>
        ({ size: EXECUTION_LIMITS.maxPhotoBytes + 1, type: 'image/jpeg' }) as Blob,
    };
    await expect(processPhoto(jpeg(), context, big)).rejects.toBeInstanceOf(PhotoProcessingError);
    await expect(processPhoto(jpeg(), context, big)).rejects.toMatchObject({ code: 'TOO_LARGE' });
  });
});

describe('requirements', () => {
  const settings = {
    photoRequirements: {
      status: 'available' as const,
      byWorkType: {
        civil: [
          { key: 'before', minCount: 1 },
          { key: 'after', minCount: 2 },
        ],
      },
      fallback: [{ key: 'general', minCount: 1 }],
    },
  };

  it('uses the activity rule, else the fallback, else one general photo', () => {
    expect(photoRequirementsOf(settings, 'civil')).toHaveLength(2);
    expect(photoRequirementsOf(settings, 'installation')).toEqual([
      { key: 'general', minCount: 1 },
    ]);
    expect(
      photoRequirementsOf(
        { photoRequirements: { status: 'unavailable', byWorkType: {}, fallback: [] } },
        null,
      ),
    ).toEqual([{ key: 'general', minCount: 1 }]);
  });

  it('assigns keys to photos and counts what is missing', () => {
    const req = photoRequirementsOf(settings, 'civil');
    const keys = assignKeys(['after', null, null], req);
    expect(keys).toEqual(['after', 'before', 'after']);
    expect(
      missingPhotos(
        keys.map((requirementKey) => ({ requirementKey })),
        req,
      ),
    ).toEqual([]);
    expect(missingPhotos([{ requirementKey: 'before' }], req)).toEqual([
      { key: 'after', minCount: 2 },
    ]);
  });
});
