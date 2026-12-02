import type { CertificateDocumentLabel, CertificateDocumentType } from '@ftth/shared';
import type { DocumentValues } from '../domain/word-document.js';

/** The Word side: reading a template and writing the values into it (ADR-064). */
export interface WordDocuments {
  /**
   * The labels that have a place in the file. Throws AppError VALIDATION_FAILED (reason NOT_DOCX)
   * when the file is not a readable Word .docx.
   */
  inspect(file: Buffer): Promise<CertificateDocumentLabel[]>;
  fill(template: Buffer, values: DocumentValues): Promise<Buffer>;
}

export type PdfSourceExtension = 'docx' | 'xlsx';

/**
 * Word (default) or Excel to PDF on the server. Throws AppError (503, reason CONVERTER_UNAVAILABLE)
 * when it cannot.
 */
export interface DocumentPdfConverter {
  toPdf(file: Buffer, extension?: PdfSourceExtension): Promise<Buffer>;
}

export interface DocumentTemplateRecord {
  id: string;
  contractId: string;
  type: CertificateDocumentType;
  storageKey: string;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  found: CertificateDocumentLabel[];
  missing: CertificateDocumentLabel[];
  uploadedById: string | null;
  /** Empty when the uploader was removed. */
  uploadedByName: string;
  uploadedAt: Date;
}

export interface DocumentTemplateRepository {
  contractExists(contractId: string): Promise<boolean>;
  /** Inserts the row and its event in one transaction. */
  insert(record: Omit<DocumentTemplateRecord, 'uploadedByName'>): Promise<void>;
  /** The contract's latest upload of the type, or null. */
  current(
    contractId: string,
    type: CertificateDocumentType,
  ): Promise<DocumentTemplateRecord | null>;
  /** ADR-069: the template pinned to a frozen version at its issue / revision, or null. */
  ofVersion(
    certificateId: string,
    version: number,
    type: CertificateDocumentType,
  ): Promise<DocumentTemplateRecord | null>;
  byId(templateId: string): Promise<DocumentTemplateRecord | null>;
}

export type DocumentFileKind = 'edited' | 'pdf';

export interface DocumentFileRecord {
  id: string;
  projectId: string;
  certificateId: string;
  version: number;
  type: CertificateDocumentType;
  kind: DocumentFileKind;
  storageKey: string;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  /** PDF rows: made from an edited Word. null on edited rows. */
  fromEdited: boolean | null;
  /** The template the system Word was filled from (PDF rows made from it), else null. */
  templateId: string | null;
  createdById: string | null;
  /** Empty when the user was removed. */
  createdByName: string;
  createdAt: Date;
}

export interface CertificateDocumentRepository {
  /** The latest row of each (type, kind) of the version. */
  latestFiles(certificateId: string, version: number): Promise<DocumentFileRecord[]>;
  latest(
    certificateId: string,
    version: number,
    type: CertificateDocumentType,
    kind: DocumentFileKind,
  ): Promise<DocumentFileRecord | null>;
  /** Inserts the row and its event (document_edited / document_pdf_frozen) in one transaction. */
  insert(record: Omit<DocumentFileRecord, 'createdByName'>): Promise<void>;
}
