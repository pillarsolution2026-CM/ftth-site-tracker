'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { errorCodeOf, errorReasonOf } from '@/shared/api/bff-client';
import type { MessageKey } from '@ftth/i18n';
import {
  certificateDrawingFileUrl,
  listCertificateDrawings,
  retryCertificateDrawing,
} from '../api/certificate-drawings-api';
import { certificatesKey } from '../api/queries';
import { CERTIFICATE_DRAWING_CONFLICT_REASONS } from '@ftth/shared';

export const DRAWINGS_POLL_MS = 4000;

export const isDrawingRunning = (status: string): boolean =>
  status === 'queued' || status === 'processing';

/** Message of a failed retry or load: the conflict reason, else the error code. */
export function drawingsErrorKey(error: unknown): MessageKey {
  const reason = errorReasonOf(error);
  return (CERTIFICATE_DRAWING_CONFLICT_REASONS as readonly string[]).includes(reason ?? '')
    ? (`certificates.drawings.reasons.${reason}` as MessageKey)
    : (`errors.${errorCodeOf(error)}` as MessageKey);
}

/**
 * The drawings of the version the page shows. A draft has none (they are made at the issue), so
 * nothing is fetched. The list is refreshed while one is queued or being written.
 */
export function useCertificateDrawings(
  projectId: string,
  certificateId: string,
  version: number,
  enabled: boolean,
) {
  const client = useQueryClient();
  const key = [...certificatesKey(projectId), 'drawings', certificateId, version] as const;
  const query = useQuery({
    enabled,
    retry: false,
    queryKey: key,
    queryFn: () => listCertificateDrawings(projectId, certificateId, version),
    refetchInterval: (state) =>
      state.state.data?.items.some((item) => isDrawingRunning(item.status))
        ? DRAWINGS_POLL_MS
        : false,
  });
  const retry = useMutation({
    mutationFn: (exportId: string) => retryCertificateDrawing(projectId, certificateId, exportId),
    onSuccess: () => client.invalidateQueries({ queryKey: key }),
    // NOT_FAILED: the file changed meanwhile; show the list as it is now.
    onError: (error) => {
      if (errorReasonOf(error) === 'NOT_FAILED') void client.invalidateQueries({ queryKey: key });
    },
  });
  const error = retry.error ?? query.error;
  return {
    loading: enabled && query.isPending,
    items: query.data?.items ?? null,
    running: query.data?.items.some((item) => isDrawingRunning(item.status)) ?? false,
    retrying: retry.isPending ? retry.variables : null,
    retry: (exportId: string) => retry.mutate(exportId),
    errorKey: error ? drawingsErrorKey(error) : null,
    fileUrl: (exportId: string) => certificateDrawingFileUrl(projectId, certificateId, exportId),
  };
}
