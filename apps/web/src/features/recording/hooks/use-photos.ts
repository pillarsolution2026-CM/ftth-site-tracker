'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { EXECUTION_LIMITS, PHOTO_JPEG_QUALITY, type GpsFix } from '@ftth/shared';
import {
  PhotoProcessingError,
  processPhoto,
  type PhotoCodec,
  type PhotoErrorCode,
  type ProcessedPhoto,
} from '../model/photo-model';

/** A processed photo on the form, with its preview (an object URL, revoked when it goes). */
export interface FormPhoto extends ProcessedPhoto {
  id: string;
  /** The requirement it was added under; null = the first one still short. */
  requirementKey: string | null;
  previewUrl: string;
}

export interface PhotoFailure {
  name: string;
  code: PhotoErrorCode;
}

export interface PhotoAddContext {
  gps: GpsFix | null;
  featureType: string;
  featureCode: string | null;
  author: string;
}

interface Deps {
  codec: PhotoCodec | null;
  now: () => Date;
  uuid: () => string;
}

/** The photos of the form: processed in the browser, previewed, removable. */
export function usePhotos({ codec, now, uuid }: Deps) {
  const [photos, setPhotos] = useState<FormPhoto[]>([]);
  const [failures, setFailures] = useState<PhotoFailure[]>([]);
  const [processing, setProcessing] = useState(0);
  const held = useRef<FormPhoto[]>([]);

  /** Moves on when the form is emptied: a photo still being processed then is dropped. */
  const generation = useRef(0);

  const commit = useCallback((next: FormPhoto[]) => {
    held.current = next;
    setPhotos(next);
  }, []);

  useEffect(
    () => () => {
      for (const photo of held.current) URL.revokeObjectURL(photo.previewUrl);
      held.current = [];
    },
    [],
  );

  const add = useCallback(
    async (
      files: readonly File[],
      requirementKey: string | null,
      asked: Promise<PhotoAddContext>,
    ) => {
      if (!codec) return;
      setFailures([]);
      const mine = generation.current;
      const context = await asked;
      for (const file of files) {
        if (mine !== generation.current) return;
        if (held.current.length >= EXECUTION_LIMITS.maxPhotosPerUpdate) {
          setFailures((current) => [...current, { name: file.name, code: 'TOO_MANY' }]);
          continue;
        }
        setProcessing((n) => n + 1);
        try {
          const processed = await processPhoto(
            file,
            {
              now: now(),
              gps: context.gps,
              featureType: context.featureType,
              featureCode: context.featureCode,
              author: context.author,
              quality: PHOTO_JPEG_QUALITY,
            },
            codec,
          );
          if (mine !== generation.current) return;
          const previewUrl = URL.createObjectURL(processed.blob);
          commit([...held.current, { ...processed, id: uuid(), requirementKey, previewUrl }]);
        } catch (error) {
          const code: PhotoErrorCode =
            error instanceof PhotoProcessingError ? error.code : 'DECODE_FAILED';
          setFailures((current) => [...current, { name: file.name, code }]);
        } finally {
          setProcessing((n) => n - 1);
        }
      }
    },
    [codec, now, uuid, commit],
  );

  const remove = useCallback(
    (id: string) => {
      const gone = held.current.find((photo) => photo.id === id);
      if (gone) URL.revokeObjectURL(gone.previewUrl);
      commit(held.current.filter((photo) => photo.id !== id));
    },
    [commit],
  );

  /** Puts photos of a refused save back on an empty form (their bytes are unchanged). */
  const load = useCallback(
    (items: readonly (ProcessedPhoto & { requirementKey: string })[]) => {
      for (const photo of held.current) URL.revokeObjectURL(photo.previewUrl);
      commit(
        items.map((item) => ({
          ...item,
          id: uuid(),
          previewUrl: URL.createObjectURL(item.blob),
        })),
      );
      setFailures([]);
    },
    [commit, uuid],
  );

  const clear = useCallback(() => {
    generation.current += 1;
    for (const photo of held.current) URL.revokeObjectURL(photo.previewUrl);
    commit([]);
    setFailures([]);
  }, [commit]);

  return { photos, failures, processing, add, remove, clear, load };
}

export type PhotosState = ReturnType<typeof usePhotos>;
