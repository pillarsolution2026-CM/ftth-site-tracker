import {
  CERTIFICATE_DOCUMENT_CONFLICT_REASONS,
  CERTIFICATE_DRAWING_CONFLICT_REASONS,
  CERTIFICATE_MATERIALS_CONFLICT_REASONS,
  CONTRACTOR_CERTIFICATE_CONFLICT_REASONS,
  INVOICE_FILE_CONFLICT_REASONS,
  TAKEOFF_SHEETS_CONFLICT_REASONS,
  certificateMaterialsFileName,
  contractorCertificateFileName,
  takeoffSheetsFileName,
  type ContractorCertificateFileFormat,
} from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';
import { ApiError } from '../../auth/api/api-client';
import { ShareUnavailableError } from '../../../shared/device/share-file';
import type { CertificateFile } from '../api/finance-api';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const PDF = 'application/pdf';

/** Name and type of a client certificate's file, as the web names it. */
export function certificateFileInfo(
  number: number,
  version: number,
  file: CertificateFile,
): { name: string; mimeType: string } {
  switch (file.kind) {
    case 'invoice':
      return { name: `invoice-${String(number)}-v${String(version)}.xlsx`, mimeType: XLSX };
    case 'sheet':
      return { name: takeoffSheetsFileName(file.sheet, number, version), mimeType: XLSX };
    case 'materials':
      return { name: certificateMaterialsFileName(number, version), mimeType: XLSX };
    case 'word':
      return { name: `${file.type}-${String(number)}-v${String(version)}.docx`, mimeType: DOCX };
    case 'pdf':
      return { name: `${file.type}-${String(number)}-v${String(version)}.pdf`, mimeType: PDF };
  }
}

export function contractorFileInfo(
  number: number,
  version: number,
  format: ContractorCertificateFileFormat,
): { name: string; mimeType: string } {
  return {
    name: contractorCertificateFileName(number, version, format),
    mimeType: format === 'pdf' ? PDF : XLSX,
  };
}

const reasonOf = (error: unknown): string | null => {
  if (!(error instanceof ApiError) || error.status !== 409) return null;
  const reason = (error.details as { reason?: unknown } | undefined)?.reason;
  return typeof reason === 'string' ? reason : null;
};

const isOneOf = <T extends string>(list: readonly T[], value: string | null): value is T =>
  value !== null && (list as readonly string[]).includes(value);

const isRateLimited = (error: unknown): boolean =>
  error instanceof ApiError && (error.status === 429 || error.code === 'RATE_LIMITED');

export type FileFamily = CertificateFile['kind'] | 'contractor' | 'drawing';

/**
 * The message of a failed download or share: the file's 409 reason (as on the web), the PDF
 * converter being down, an app too old to share (new APK needed), offline, or anything else.
 */
export function fileErrorKey(error: unknown, family: FileFamily): MessageKey {
  if (error instanceof ShareUnavailableError) return 'mobileFinance.updateApp';
  if (error instanceof ApiError && error.code === 'NETWORK') return 'mobileFinance.offline';
  if (isRateLimited(error)) return 'errors.RATE_LIMITED';
  // 503 with `details.reason` CONVERTER_UNAVAILABLE: the server cannot make PDFs right now.
  const converterDown =
    error instanceof ApiError &&
    error.status === 503 &&
    (error.details as { reason?: unknown } | undefined)?.reason === 'CONVERTER_UNAVAILABLE';
  const reason = reasonOf(error);
  switch (family) {
    case 'invoice':
      if (isOneOf(INVOICE_FILE_CONFLICT_REASONS, reason)) {
        return `certificates.invoice.reasons.${reason}`;
      }
      break;
    case 'sheet':
      if (isOneOf(TAKEOFF_SHEETS_CONFLICT_REASONS, reason)) {
        return `certificates.sheets.reasons.${reason}`;
      }
      break;
    case 'materials':
      if (isOneOf(CERTIFICATE_MATERIALS_CONFLICT_REASONS, reason)) {
        return `certificates.materials.reasons.${reason}`;
      }
      break;
    case 'word':
    case 'pdf':
      if (converterDown) return 'certificates.documents.converterUnavailable';
      if (isOneOf(CERTIFICATE_DOCUMENT_CONFLICT_REASONS, reason)) {
        return `certificates.documents.reasons.${reason}`;
      }
      break;
    case 'drawing':
      if (isOneOf(CERTIFICATE_DRAWING_CONFLICT_REASONS, reason)) {
        return `certificates.drawings.reasons.${reason}`;
      }
      break;
    case 'contractor':
      if (converterDown) return 'contractorCertificates.reasons.CONVERTER_UNAVAILABLE';
      if (isOneOf(CONTRACTOR_CERTIFICATE_CONFLICT_REASONS, reason)) {
        return `contractorCertificates.reasons.${reason}`;
      }
      break;
  }
  return 'mobileFinance.fileFailed';
}

/** The message of a failed contractor-certificate write: its 409 reason, else the general one. */
export function contractorErrorKey(error: unknown): MessageKey {
  if (error instanceof ApiError && error.code === 'NETWORK') return 'mobileFinance.offline';
  if (isRateLimited(error)) return 'errors.RATE_LIMITED';
  const reason = reasonOf(error);
  return isOneOf(CONTRACTOR_CERTIFICATE_CONFLICT_REASONS, reason)
    ? `contractorCertificates.reasons.${reason}`
    : 'mobileFinance.failed';
}

export const isContractorVersionChanged = (error: unknown): boolean =>
  reasonOf(error) === 'VERSION_CHANGED';
