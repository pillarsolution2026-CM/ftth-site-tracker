'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { errorCodeOf, type ClientErrorCode } from '@/shared/api/bff-client';
import { useProject } from '@/features/projects/hooks/project-access-context';
import {
  crossConnectionSheetKey,
  downloadSheet,
  getCrossConnectionSheet,
} from '../api/cross-connection-api';
import type { SheetView } from '../model/cross-connection-sheet-model';

/** ADR-089: the values of one cabinet's sheet, the view of its box table and the Excel download. */
export function useCrossConnectionSheet(
  projectId: string,
  siteId: string,
  cabinetKey: string | null,
) {
  const { can } = useProject();
  const canRead = can('execution:read');
  const [view, setView] = useState<SheetView>('ports');
  const [downloadError, setDownloadError] = useState<ClientErrorCode | null>(null);
  const key = cabinetKey ?? '';
  const sheet = useQuery({
    retry: false,
    enabled: canRead && cabinetKey !== null,
    queryKey: crossConnectionSheetKey(projectId, siteId, key),
    queryFn: () => getCrossConnectionSheet(projectId, siteId, key),
  });
  const download = useMutation({
    mutationFn: () => downloadSheet(projectId, siteId, key),
    onMutate: () => setDownloadError(null),
    onError: (error) => setDownloadError(errorCodeOf(error)),
  });
  return {
    canRead,
    hasCabinet: cabinetKey !== null,
    data: sheet.data ?? null,
    errorCode: sheet.error ? errorCodeOf(sheet.error) : null,
    view,
    setView,
    downloading: download.isPending,
    downloadError,
    download: () => download.mutate(),
  };
}
