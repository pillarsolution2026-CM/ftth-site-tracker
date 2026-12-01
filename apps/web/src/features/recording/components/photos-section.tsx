'use client';

import type { PhotoRequirement } from '@ftth/shared';
import { Button } from '@/shared/ui/button';
import { Ltr } from '@/shared/ui/ltr';
import { Notice } from '@/shared/ui/notice';
import { useI18n } from '@/shared/i18n/locale-provider';
import type { GpsStatus } from '../hooks/use-gps';
import type { FormPhoto, PhotoFailure } from '../hooks/use-photos';
import { PhotoPicker } from './photo-picker';

interface Props {
  photos: readonly FormPhoto[];
  failures: readonly PhotoFailure[];
  processing: number;
  requirements: readonly PhotoRequirement[];
  /** Photos still missing, in total. */
  missingCount: number;
  max: number;
  gpsStatus: GpsStatus;
  gpsAccuracyM: number | null;
  gpsDistanceM: number | null;
  onAdd: (files: File[], requirementKey: string | null) => void;
  onRemove: (id: string) => void;
  onGps: () => void;
}

function GpsBlock({
  status,
  accuracyM,
  distanceM,
  onGps,
}: {
  status: GpsStatus;
  accuracyM: number | null;
  distanceM: number | null;
  onGps: () => void;
}) {
  const { t } = useI18n();
  const text =
    status === 'ok'
      ? t('recording.gps.ok', { accuracy: accuracyM === null ? '—' : Math.round(accuracyM) })
      : status === 'locating'
        ? t('field.update.gpsLocating')
        : status === 'denied'
          ? t('recording.gps.denied')
          : status === 'unavailable'
            ? t('recording.gps.unavailable')
            : t('recording.gps.none');
  return (
    <div className="flex flex-wrap items-center gap-3" data-gps-status={status}>
      <Button variant="outline" disabled={status === 'locating'} onClick={onGps}>
        {status === 'idle' ? t('recording.gps.get') : t('field.update.gpsRetry')}
      </Button>
      <span role="status" className="text-sm">
        {text}
        {status === 'ok' && distanceM !== null ? (
          <>
            {' · '}
            <Ltr>{t('recording.gps.distance', { distance: Math.round(distanceM) })}</Ltr>
          </>
        ) : null}
      </span>
    </div>
  );
}

/** Photos from the camera or the files, processed in the browser; at least what is required. */
export function PhotosSection(props: Props) {
  const { t } = useI18n();
  const busy = props.processing > 0;
  const full = props.photos.length >= props.max;
  const several = props.requirements.length > 1;
  return (
    <div className="flex flex-col gap-3">
      <GpsBlock
        status={props.gpsStatus}
        accuracyM={props.gpsAccuracyM}
        distanceM={props.gpsDistanceM}
        onGps={props.onGps}
      />
      <p className="m-0 text-sm" data-photos-required>
        {props.missingCount > 0
          ? t('recording.photos.missing', { count: props.missingCount })
          : t('field.update.photosComplete')}
        {' · '}
        {t('recording.photos.taken', { count: props.photos.length, max: props.max })}
      </p>
      {several ? (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {props.requirements.map((requirement) => (
            <li key={requirement.key} className="flex flex-wrap items-center gap-2">
              <span>
                <Ltr>{requirement.key}</Ltr>
                {' · '}
                {t('recording.photos.requirement', { count: requirement.minCount })}
              </span>
              <PhotoPicker
                idBase={`photo-${requirement.key}`}
                disabled={busy || full}
                onFiles={(files) => props.onAdd(files, requirement.key)}
              />
            </li>
          ))}
        </ul>
      ) : (
        <PhotoPicker
          idBase="photo"
          disabled={busy || full}
          onFiles={(files) => props.onAdd(files, props.requirements[0]?.key ?? null)}
        />
      )}
      {busy ? (
        <p role="status" className="m-0 text-sm">
          {t('field.update.processingPhoto')}
        </p>
      ) : null}
      {props.failures.map((failure) => (
        <Notice key={`${failure.name}-${failure.code}`} kind="error">
          <span data-photo-error={failure.code}>
            <Ltr>{failure.name}</Ltr>: {t(`recording.photos.errors.${failure.code}`)}
          </span>
        </Notice>
      ))}
      {props.photos.length === 0 ? (
        <p className="m-0">{t('recording.photos.none')}</p>
      ) : (
        <ul
          className="m-0 flex list-none flex-wrap gap-3 p-0"
          aria-label={t('recording.photos.list')}
        >
          {props.photos.map((photo, index) => (
            <li key={photo.id} className="flex flex-col items-start gap-1">
              {/* A local preview of the browser's own bytes: next/image cannot show a blob URL. */}
              <img
                src={photo.previewUrl}
                alt={t('recording.photos.preview', { n: index + 1 })}
                className="h-28 w-28 rounded-md border border-(--color-border) object-cover"
              />
              <Button
                variant="outline"
                onClick={() => props.onRemove(photo.id)}
                aria-label={t('recording.photos.remove', { n: index + 1 })}
              >
                {t('recording.line.remove')}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
