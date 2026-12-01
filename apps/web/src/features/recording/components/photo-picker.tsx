'use client';

import { useRef } from 'react';
import { Button } from '@/shared/ui/button';
import { useI18n } from '@/shared/i18n/locale-provider';

interface Props {
  /** Distinguishes the pickers of several requirements. */
  idBase: string;
  disabled: boolean;
  onFiles: (files: File[]) => void;
}

/** Two buttons: the camera (a phone browser opens it) and the files of the device. */
export function PhotoPicker({ idBase, disabled, onFiles }: Props) {
  const { t } = useI18n();
  const camera = useRef<HTMLInputElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const take = (input: HTMLInputElement) => {
    if (input.files && input.files.length > 0) onFiles(Array.from(input.files));
    // The same file may be picked again.
    input.value = '';
  };
  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" disabled={disabled} onClick={() => camera.current?.click()}>
        {t('recording.photos.camera')}
      </Button>
      <Button variant="outline" disabled={disabled} onClick={() => files.current?.click()}>
        {t('recording.photos.file')}
      </Button>
      <input
        ref={camera}
        id={`${idBase}-camera`}
        data-testid={`${idBase}-camera`}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        aria-label={t('recording.photos.camera')}
        onChange={(event) => take(event.currentTarget)}
      />
      <input
        ref={files}
        id={`${idBase}-file`}
        data-testid={`${idBase}-file`}
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-label={t('recording.photos.file')}
        onChange={(event) => take(event.currentTarget)}
      />
    </div>
  );
}
