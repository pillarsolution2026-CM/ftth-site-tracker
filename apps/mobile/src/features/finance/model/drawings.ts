import {
  CERTIFICATE_DRAWING_CONFLICT_REASONS,
  certificateDrawingFileName,
  type AsBuiltExport,
  type AsBuiltExportStatus,
} from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';
import { ApiError } from '../../auth/api/api-client';

/** How often the list is read again while a file is queued or being written. */
export const DRAWINGS_POLL_MS = 4000;

export const isDrawingRunning = (status: AsBuiltExportStatus): boolean =>
  status === 'queued' || status === 'processing';

export const anyDrawingRunning = (items: readonly AsBuiltExport[]): boolean =>
  items.some((item) => isDrawingRunning(item.status));

export const DRAWING_STATUS_KEY: Record<AsBuiltExportStatus, MessageKey> = {
  queued: 'asbuiltReview.exports.status.queued',
  processing: 'asbuiltReview.exports.status.processing',
  done: 'asbuiltReview.exports.status.done',
  failed: 'asbuiltReview.exports.status.failed',
};

/** A mark beside the word, so the state is never told by colour alone. */
export const DRAWING_STATUS_MARK: Record<AsBuiltExportStatus, string> = {
  queued: '…',
  processing: '…',
  done: '✓',
  failed: '⚠',
};

export const kilobytes = (bytes: number): string =>
  `${String(Math.max(1, Math.round(bytes / 1024)))} KB`;

/** Name and type of a certificate drawing's file, as the server names it. */
export function drawingFileInfo(
  number: number,
  version: number,
  item: AsBuiltExport,
): { name: string; mimeType: string } {
  return {
    name: certificateDrawingFileName(number, version, item.drawing.kind, item.id),
    mimeType: 'application/dxf',
  };
}

/** 409 NOT_FAILED on a retry: the file is no longer one to write again; the list is read anew. */
export const isNotFailed = (error: unknown): boolean =>
  error instanceof ApiError &&
  error.status === 409 &&
  (error.details as { reason?: unknown } | undefined)?.reason === 'NOT_FAILED';

/** The message of a failed read or retry: the 409 reason of the drawings, offline, or the rest. */
export function drawingsErrorKey(error: unknown): MessageKey {
  if (error instanceof ApiError) {
    if (error.code === 'NETWORK') return 'mobileFinance.offline';
    if (error.status === 429 || error.code === 'RATE_LIMITED') return 'errors.RATE_LIMITED';
    const reason = (error.details as { reason?: unknown } | undefined)?.reason;
    if (
      error.status === 409 &&
      typeof reason === 'string' &&
      (CERTIFICATE_DRAWING_CONFLICT_REASONS as readonly string[]).includes(reason)
    ) {
      return `certificates.drawings.reasons.${reason as (typeof CERTIFICATE_DRAWING_CONFLICT_REASONS)[number]}`;
    }
  }
  return 'mobileFinance.failed';
}
