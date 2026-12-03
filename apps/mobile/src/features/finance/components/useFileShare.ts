import { useCallback, useState } from 'react';
import type { MessageKey } from '@ftth/i18n';
import type { DownloadedFile } from '../../auth/api/api-client';
import { shareFile } from '../../../shared/device/share-file';
import { fileErrorKey, type FileFamily } from '../model/files';

export type ShareRunner = (
  id: string,
  family: FileFamily,
  info: { name: string; mimeType: string },
  fetch: () => Promise<DownloadedFile>,
) => Promise<void>;

/** One download-and-share at a time, with the message of the last failure (ADR-074 part 2-B). */
export function useFileShare(share: typeof shareFile = shareFile) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const run = useCallback<ShareRunner>(
    async (id, family, info, fetch) => {
      setBusyId(id);
      setError(null);
      try {
        const file = await fetch();
        await share(info.name, file.bytes, info.mimeType);
      } catch (failure) {
        setError(fileErrorKey(failure, family));
      } finally {
        setBusyId(null);
      }
    },
    [share],
  );
  return { busyId, error, run, setError };
}
