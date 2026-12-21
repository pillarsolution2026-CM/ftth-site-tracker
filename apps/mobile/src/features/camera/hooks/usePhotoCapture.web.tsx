import { useCallback, type ReactElement } from 'react';
import * as Crypto from 'expo-crypto';
import { deviceVault } from '../../../shared/crypto/device-key';
import { writeFileBytes } from '../../../shared/device/files.web';
import type { CapturedPhoto } from '../../update/model/update-wizard';
import { JPEG_QUALITY, targetSize, toHex, watermarkLines } from '../model/photo-processing';
import { composeWatermarkedJpeg, imageSize, pickImageFile } from '../model/web-photo';
import type { CaptureRequest } from './usePhotoCapture';

export type { CaptureRequest, PhotoSource } from './usePhotoCapture';

/**
 * The web twin of the camera pipeline (ADR-072): the same size limit, watermark lines and JPEG
 * quality; the hash is over the exact bytes uploaded; only a sealed copy is kept (IndexedDB).
 * Nothing has to be rendered, so `composer` is always null.
 */
export function usePhotoCapture(): {
  composer: ReactElement | null;
  capture(request: CaptureRequest): Promise<CapturedPhoto | null>;
} {
  const capture = useCallback(async (request: CaptureRequest): Promise<CapturedPhoto | null> => {
    // First, before any await: Safari opens the camera only inside the tap.
    const picked = pickImageFile(request.source ?? 'camera');
    const file = await picked;
    if (!file) return null;

    const natural = await imageSize(file);
    const size = targetSize(natural.width, natural.height);
    const takenAt = new Date();
    const lines = watermarkLines({ ...request.watermark, takenAt, gps: request.gps });
    const bytes = await composeWatermarkedJpeg(file, size, lines, JPEG_QUALITY);

    const sha256 = toHex(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, bytes));
    const photoId = Crypto.randomUUID();
    const fileUri = await writeFileBytes(
      `photos/${photoId}.sealed`,
      await deviceVault().sealBytes(bytes),
    );
    return {
      photoId,
      requirementKey: request.requirementKey,
      fileUri,
      sha256,
      sizeBytes: bytes.length,
      takenAt: takenAt.toISOString(),
      gps: request.gps,
    };
  }, []);

  return { composer: null, capture };
}
