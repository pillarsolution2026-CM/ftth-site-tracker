import type { MessageKey } from '@ftth/i18n';
import { ImportInvalidDetailsSchema, type ImportInvalidDetails } from '@ftth/shared';
import { ApiError } from '../../auth/api/api-client';
import { PickerUnavailableError } from '../../../shared/device/pick-file';

/** The message of a failed pick or preview: an old app, no network, else the error code's text. */
export function previewErrorKey(error: unknown): MessageKey {
  if (error instanceof PickerUnavailableError) return 'mobileFinance.updateApp';
  if (!(error instanceof ApiError)) return 'errors.INTERNAL';
  if (error.code === 'NETWORK') return 'mobileFinance.offline';
  return `errors.${error.code}`;
}

/** IMPORT_INVALID on commit: what the server found when it read the file again (or null). */
export function invalidDetailsOf(error: unknown): ImportInvalidDetails | null | undefined {
  if (!(error instanceof ApiError) || error.code !== 'IMPORT_INVALID') return undefined;
  const parsed = ImportInvalidDetailsSchema.safeParse(error.details);
  return parsed.success ? parsed.data : null;
}
