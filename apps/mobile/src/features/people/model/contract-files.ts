import type { MessageKey } from '@ftth/i18n';
import { ApiError } from '../../auth/api/api-client';
import { PickerUnavailableError, type PickedFile } from '../../../shared/device/pick-file';
import { ShareUnavailableError } from '../../../shared/device/share-file';

/** What a picked file is checked for before it is sent (the server checks again). */
export type UploadKind = 'xlsx' | 'docx' | 'pdf';

/** The size limit in MB as people read it («5 MB»). */
export const megabytes = (bytes: number): string => `${String(Math.round(bytes / 1048576))} MB`;

/** A picked file over the limit (the type is checked by the picker's extension). */
export const tooBig = (file: PickedFile, maxBytes: number | null): boolean =>
  maxBytes !== null && file.size !== null && file.size > maxBytes;

const ONLY: Record<UploadKind, MessageKey> = {
  xlsx: 'admin.contracts.invoiceTemplate.onlyXlsx',
  docx: 'certificates.documents.onlyDocx',
  pdf: 'attachments.onlyPdf',
};

/** The message for a file of another type. */
export const wrongTypeKey = (kind: UploadKind): MessageKey => ONLY[kind];

/**
 * The message of a failed upload, download or delete of a contract or certificate file, in the
 * web's words: the file's type refused (NOT_XLSX, NOT_DOCX, UNSUPPORTED_FILE), the imported source
 * kept, an old app or no network, else the error code's text.
 */
export function fileActionErrorKey(error: unknown, kind: UploadKind): MessageKey {
  if (error instanceof PickerUnavailableError || error instanceof ShareUnavailableError) {
    return 'mobileFinance.updateApp';
  }
  if (!(error instanceof ApiError)) return 'errors.INTERNAL';
  if (error.code === 'NETWORK') return 'mobileFinance.offline';
  const reason = (error.details as { reason?: unknown } | undefined)?.reason;
  if (reason === 'NOT_XLSX' || reason === 'NOT_DOCX' || error.code === 'UNSUPPORTED_FILE') {
    return wrongTypeKey(kind);
  }
  if (reason === 'IMPORT_SOURCE_PROTECTED') return 'attachments.notDeletable';
  return `errors.${error.code}`;
}
