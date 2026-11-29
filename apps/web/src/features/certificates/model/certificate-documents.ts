import {
  CERTIFICATE_DOCUMENT_CONFLICT_REASONS,
  CERTIFICATE_DOCUMENT_MAX_BYTES,
  type CertificateDocumentConflictReason,
  type CertificateDocumentLabel,
  type CertificateDocumentType,
} from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';
import { ApiClientError, errorCodeOf, errorReasonOf } from '@/shared/api/bff-client';

/**
 * How each label is written in the template, as the admin must type it: the word the system
 * searches for, then brackets or dots that receive the value. These are the client's own Arabic
 * words, so they are not translated.
 */
export const DOCUMENT_LABEL_TEXT: Readonly<Record<CertificateDocumentLabel, string>> = {
  certificateNumber: 'مستخلص … رقم (…)',
  workOrder: 'أمر تكليف رقم (…)',
  central: 'سنترال ……',
  governorate: 'محافظة ……',
  sites: 'مواقع (…)',
  total: 'إجمالي قيمة (…)',
};

export const DOCX_CONTENT_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export type DocumentFileProblem = 'type' | 'size' | null;

/** Client-side check before an upload (the API checks again): .docx only, within the limit. */
export function documentFileProblem(
  file: Pick<File, 'name' | 'type' | 'size'>,
): DocumentFileProblem {
  if (!/\.docx$/i.test(file.name)) return 'type';
  if (file.type !== '' && file.type !== DOCX_CONTENT_TYPE) return 'type';
  if (file.size > CERTIFICATE_DOCUMENT_MAX_BYTES) return 'size';
  return null;
}

export const DOCUMENT_REASON_MESSAGES: Readonly<
  Record<CertificateDocumentConflictReason, MessageKey>
> = {
  NOT_ISSUED: 'certificates.documents.reasons.NOT_ISSUED',
  VERSION_NOT_FOUND: 'certificates.documents.reasons.VERSION_NOT_FOUND',
  DOCUMENT_TEMPLATE_MISSING: 'certificates.documents.reasons.DOCUMENT_TEMPLATE_MISSING',
  DOCUMENT_TEMPLATE_LABELS_MISSING:
    'certificates.documents.reasons.DOCUMENT_TEMPLATE_LABELS_MISSING',
  PDF_MISSING: 'certificates.documents.reasons.PDF_MISSING',
};

export interface DocumentError {
  key: MessageKey;
  /** DOCUMENT_TEMPLATE_LABELS_MISSING: the Arabic texts of the labels the template lacks. */
  missing: string[];
}

/** Message of a failed documents call: 503 converter, the 409 reason (with missing labels), else the code. */
export function documentErrorOf(error: unknown): DocumentError {
  const reason = errorReasonOf(error);
  if (
    (error instanceof ApiClientError && error.status === 503) ||
    reason === 'CONVERTER_UNAVAILABLE'
  ) {
    return { key: 'certificates.documents.converterUnavailable', missing: [] };
  }
  if (reason === 'NOT_DOCX') return { key: 'certificates.documents.onlyDocx', missing: [] };
  if (!(CERTIFICATE_DOCUMENT_CONFLICT_REASONS as readonly string[]).includes(reason ?? '')) {
    return { key: `errors.${errorCodeOf(error)}`, missing: [] };
  }
  const known = reason as CertificateDocumentConflictReason;
  const details = error instanceof ApiClientError ? error.details : null;
  const raw =
    known === 'DOCUMENT_TEMPLATE_LABELS_MISSING' && typeof details === 'object' && details !== null
      ? (details as { missing?: unknown }).missing
      : null;
  const missing = (Array.isArray(raw) ? raw : []).flatMap((label: unknown) =>
    typeof label === 'string' && label in DOCUMENT_LABEL_TEXT
      ? [DOCUMENT_LABEL_TEXT[label as CertificateDocumentLabel]]
      : [],
  );
  return { key: DOCUMENT_REASON_MESSAGES[known], missing };
}

const FILE_PREFIX: Readonly<Record<CertificateDocumentType, string>> = {
  warranty: 'warranty',
  sectorLetter: 'sector-letter',
  handover: 'handover',
};

/** Name of a downloaded file, e.g. `warranty-3-v2.docx`. */
export function documentFileName(
  type: CertificateDocumentType,
  number: string,
  version: number,
  extension: 'docx' | 'pdf',
): string {
  return `${FILE_PREFIX[type]}-${number.replaceAll('/', '-')}-v${String(version)}.${extension}`;
}
