import type { GpsFix } from '@ftth/shared';
import { browserOutbox, deviceIdOf, type OutboxStore } from '../model/outbox';
import type { DecodedImage, PhotoCodec } from '../model/photo-model';
import { recordingApi, type RecordingApi } from './recording-api';

export type GpsFailure = 'denied' | 'unavailable';

export class GpsError extends Error {
  constructor(readonly reason: GpsFailure) {
    super(reason);
    this.name = 'GpsError';
  }
}

/**
 * Everything the screen takes from the browser, in one place so tests can swap it: the server,
 * the outbox (IndexedDB), the photo codec (canvas + crypto.subtle), the GPS, the clock, ids.
 */
export interface RecordingServices {
  api: RecordingApi;
  /** null: a browser without IndexedDB, which cannot keep the work safe. */
  outbox: OutboxStore | null;
  /** null: a browser without crypto.subtle (an insecure page) or a canvas. */
  codec: PhotoCodec | null;
  position(): Promise<GpsFix>;
  now(): Date;
  uuid(): string;
  /** This browser's device id (a UUID kept in localStorage). */
  deviceId(): string;
}

function browserPosition(): Promise<GpsFix> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      reject(new GpsError('unavailable'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) =>
        resolve({
          lon: position.coords.longitude,
          lat: position.coords.latitude,
          accuracyM: Number.isFinite(position.coords.accuracy) ? position.coords.accuracy : null,
          at: new Date(position.timestamp).toISOString(),
        }),
      (error) => reject(new GpsError(error.code === 1 ? 'denied' : 'unavailable')),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    );
  });
}

interface BrowserImage extends DecodedImage {
  source: CanvasImageSource;
  close(): void;
}

async function decodeImage(file: Blob): Promise<BrowserImage> {
  if (typeof createImageBitmap === 'function') {
    // The orientation of the camera (EXIF) is applied, so a portrait photo is not drawn on its side.
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    return {
      width: bitmap.width,
      height: bitmap.height,
      source: bitmap,
      close: () => bitmap.close(),
    };
  }
  const url = URL.createObjectURL(file);
  try {
    const element = new Image();
    element.src = url;
    await element.decode();
    return {
      width: element.naturalWidth,
      height: element.naturalHeight,
      source: element,
      close: () => undefined,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Burns the lines into a band at the bottom (Latin text, left to right). */
function drawWatermark(
  ctx: CanvasRenderingContext2D,
  size: { width: number; height: number },
  lines: readonly string[],
): void {
  const font = Math.max(14, Math.round(size.width / 40));
  const pad = Math.round(font / 2);
  const lineHeight = Math.round(font * 1.25);
  const band = lines.length * lineHeight + pad * 2;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
  ctx.fillRect(0, size.height - band, size.width, band);
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold ${font}px sans-serif`;
  ctx.direction = 'ltr';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  lines.forEach((line, i) => ctx.fillText(line, pad, size.height - band + pad + i * lineHeight));
}

function browserCodec(): PhotoCodec {
  return {
    decode: decodeImage,
    async encode(image, size, lines, quality) {
      const decoded = image as BrowserImage;
      const canvas = document.createElement('canvas');
      canvas.width = size.width;
      canvas.height = size.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('No canvas');
      ctx.drawImage(decoded.source, 0, 0, size.width, size.height);
      decoded.close();
      drawWatermark(ctx, size, lines);
      return new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (blob) => (blob ? resolve(blob) : reject(new Error('Encoding failed'))),
          'image/jpeg',
          quality,
        ),
      );
    },
    async sha256(bytes) {
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
    },
  };
}

const cryptoUsable = (): boolean =>
  typeof crypto !== 'undefined' &&
  typeof crypto.subtle?.digest === 'function' &&
  typeof crypto.randomUUID === 'function';

/** The services of a real browser; capabilities it lacks come back null. */
export function browserServices(): RecordingServices {
  const usable = cryptoUsable();
  return {
    api: recordingApi,
    outbox: usable ? browserOutbox() : null,
    codec: usable ? browserCodec() : null,
    position: browserPosition,
    now: () => new Date(),
    uuid: () => crypto.randomUUID(),
    deviceId: () => deviceIdOf(window.localStorage, () => crypto.randomUUID()),
  };
}
