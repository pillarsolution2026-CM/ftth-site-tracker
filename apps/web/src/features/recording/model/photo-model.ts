import {
  EXECUTION_LIMITS,
  PHOTO_MAX_DIMENSION_PX,
  type GpsFix,
  type PhotoRequirement,
} from '@ftth/shared';

/** A GPS fix stands for a photo only when the file is at most this old (ADR-067). */
export const GPS_FRESH_MS = 5 * 60 * 1000;

/** Target size keeping the aspect ratio, long side ≤ 1600 px (plan); never upscales. */
export function targetSize(
  width: number,
  height: number,
  maxDimension = PHOTO_MAX_DIMENSION_PX,
): { width: number; height: number } {
  const longSide = Math.max(width, height);
  if (longSide <= maxDimension) return { width, height };
  const scale = maxDimension / longSide;
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/**
 * When the photo was taken: the file's own time, never later than now. An old file is never
 * claimed to be taken now; a file without a usable time counts as taken now.
 */
export function takenAtOf(lastModified: number, now: Date): Date {
  if (!Number.isFinite(lastModified) || lastModified <= 0) return now;
  return new Date(Math.min(lastModified, now.getTime()));
}

/** The browser fix goes with the photo only if the file is not older than 5 minutes. */
export function photoGpsFor(fix: GpsFix | null, lastModified: number, now: Date): GpsFix | null {
  if (fix === null || !Number.isFinite(lastModified)) return null;
  return now.getTime() - lastModified <= GPS_FRESH_MS ? fix : null;
}

export interface WatermarkInput {
  featureCode: string | null;
  /** Feature type, or `planning` for the «التخطيط» button. */
  featureType: string;
  takenAt: Date;
  gps: GpsFix | null;
  /** The signed-in user's display name. */
  author: string;
}

/**
 * The text burnt into every photo: element, time, GPS, author. Latin digits and an ISO-like time
 * so it reads the same in every language (codes and numbers stay LTR).
 */
export function watermarkLines(input: WatermarkInput): string[] {
  const pad = (n: number) => String(n).padStart(2, '0');
  const t = input.takenAt;
  const time = `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())} ${pad(
    t.getHours(),
  )}:${pad(t.getMinutes())}:${pad(t.getSeconds())}`;
  const gps = input.gps
    ? `${input.gps.lat.toFixed(6)}, ${input.gps.lon.toFixed(6)}${
        input.gps.accuracyM === null ? '' : ` ±${Math.round(input.gps.accuracyM)} m`
      }`
    : 'GPS —';
  return [
    `${input.featureType.toUpperCase()} ${input.featureCode ?? ''}`.trim(),
    time,
    gps,
    input.author,
  ];
}

/** Lower-case hex of a digest. */
export function toHex(digest: ArrayBuffer | Uint8Array): string {
  const bytes = digest instanceof Uint8Array ? digest : new Uint8Array(digest);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

// ---------- the pipeline, over an injected codec (the browser's canvas in the app) ----------

export interface DecodedImage {
  width: number;
  height: number;
}

export interface PhotoCodec {
  /** Decodes an image file with its EXIF orientation applied. */
  decode(file: Blob): Promise<DecodedImage>;
  /** Draws the image at `size`, burns the watermark in and encodes JPEG at the given quality. */
  encode(
    image: DecodedImage,
    size: { width: number; height: number },
    lines: readonly string[],
    quality: number,
  ): Promise<Blob>;
  sha256(bytes: ArrayBuffer): Promise<string>;
}

export const PHOTO_ERRORS = [
  'NOT_IMAGE',
  'DECODE_FAILED',
  'TOO_LARGE',
  'ENCODE_FAILED',
  'TOO_MANY',
] as const;
export type PhotoErrorCode = (typeof PHOTO_ERRORS)[number];

export class PhotoProcessingError extends Error {
  constructor(readonly code: PhotoErrorCode) {
    super(code);
    this.name = 'PhotoProcessingError';
  }
}

export interface ProcessedPhoto {
  /** The exact JPEG that is hashed, stored in the outbox and uploaded. */
  bytes: ArrayBuffer;
  blob: Blob;
  sha256: string;
  sizeBytes: number;
  takenAt: string;
  gps: GpsFix | null;
}

export interface ProcessContext {
  now: Date;
  /** The browser fix when there is one. */
  gps: GpsFix | null;
  featureType: string;
  featureCode: string | null;
  author: string;
  quality: number;
}

/** A file picked on the page → the JPEG to record (resized, watermarked, hashed). */
export async function processPhoto(
  file: File,
  context: ProcessContext,
  codec: PhotoCodec,
): Promise<ProcessedPhoto> {
  if (!file.type.startsWith('image/')) throw new PhotoProcessingError('NOT_IMAGE');
  let image: DecodedImage;
  try {
    image = await codec.decode(file);
  } catch {
    throw new PhotoProcessingError('DECODE_FAILED');
  }
  const takenAt = takenAtOf(file.lastModified, context.now);
  const gps = photoGpsFor(context.gps, file.lastModified, context.now);
  const lines = watermarkLines({
    featureCode: context.featureCode,
    featureType: context.featureType,
    takenAt,
    gps,
    author: context.author,
  });
  let blob: Blob;
  try {
    blob = await codec.encode(image, targetSize(image.width, image.height), lines, context.quality);
  } catch {
    throw new PhotoProcessingError('ENCODE_FAILED');
  }
  if (blob.size < 1 || blob.type !== 'image/jpeg') throw new PhotoProcessingError('ENCODE_FAILED');
  if (blob.size > EXECUTION_LIMITS.maxPhotoBytes) throw new PhotoProcessingError('TOO_LARGE');
  const bytes = await blob.arrayBuffer();
  return {
    bytes,
    blob,
    sha256: await codec.sha256(bytes),
    sizeBytes: bytes.byteLength,
    takenAt: takenAt.toISOString(),
    gps,
  };
}

// ---------- requirements ----------

/** Photo requirements of the activity; the generic one (min 1) while Phase 2 sets none. */
export function photoRequirementsOf(
  settings: {
    photoRequirements: {
      status: 'available' | 'unavailable';
      byWorkType: Record<string, PhotoRequirement[]>;
      fallback: PhotoRequirement[];
    };
  },
  workType: string | null,
): PhotoRequirement[] {
  const rules = settings.photoRequirements;
  const own = workType !== null && rules.status === 'available' ? rules.byWorkType[workType] : null;
  const list = own && own.length > 0 ? own : rules.fallback;
  return list.length > 0 ? list : [{ key: 'general', minCount: 1 }];
}

export interface PhotoKeyed {
  requirementKey: string;
}

/**
 * The requirement key of every photo. A photo added before the activity was chosen (or under a
 * key the activity does not know) takes the first requirement still short of photos, else the
 * first requirement.
 */
export function assignKeys(
  chosen: readonly (string | null)[],
  requirements: readonly PhotoRequirement[],
): string[] {
  const known = new Set(requirements.map((requirement) => requirement.key));
  const keys: (string | null)[] = chosen.map((key) =>
    key !== null && known.has(key) ? key : null,
  );
  for (const [index, key] of keys.entries()) {
    if (key !== null) continue;
    const short = requirements.find(
      (requirement) =>
        keys.filter((other) => other === requirement.key).length < requirement.minCount,
    );
    keys[index] = short?.key ?? requirements[0]?.key ?? 'general';
  }
  return keys.map((key) => key ?? 'general');
}

/** Requirements still short of photos, with how many are missing. */
export function missingPhotos(
  photos: readonly PhotoKeyed[],
  requirements: readonly PhotoRequirement[],
): PhotoRequirement[] {
  return requirements
    .map((requirement) => ({
      key: requirement.key,
      minCount:
        requirement.minCount -
        photos.filter((photo) => photo.requirementKey === requirement.key).length,
    }))
    .filter((requirement) => requirement.minCount > 0);
}
