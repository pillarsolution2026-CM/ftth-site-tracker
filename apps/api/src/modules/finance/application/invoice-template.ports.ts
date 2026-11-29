import type {
  CertificateLine,
  CertificateTotals,
  InvoiceTemplateLabel,
  InvoiceTemplateLabelPlaceSchema,
} from '@ftth/shared';
import type { z } from 'zod';

export type InvoiceTemplateLabelPlace = z.infer<typeof InvoiceTemplateLabelPlaceSchema>;

/** Where the labels of an uploaded template are (ADR-063 part 5-A). */
export interface ScannedTemplate {
  found: InvoiceTemplateLabelPlace[];
  missing: InvoiceTemplateLabel[];
}

/** What the invoice file shows, all from the frozen certificate version and its work order. */
export interface InvoiceFill {
  invoiceNumber: string;
  workOrderNumber: string;
  /** dd/mm/yyyy. */
  issueDate: string;
  site: string;
  central: string;
  lines: readonly CertificateLine[];
  totals: CertificateTotals;
  /** The version's frozen علاوة % (null = none: the template's allowance row is written as 0). */
  allowancePercent: string | null;
  /** The contract VAT % frozen with the version. */
  vatPercent: string;
}

/** The Excel side: reading a template and writing an invoice on it. */
export interface InvoiceWorkbook {
  /** Throws AppError UNSUPPORTED_FILE (422) when the file is not a readable .xlsx. */
  scan(file: Buffer): Promise<ScannedTemplate>;
  /**
   * `textCells`: quantity / price cells written as exact text (a JS number would lose a digit).
   * Throws AppError CONFLICT TEMPLATE_LABELS_MISSING (details.missing ['allowance'] / ['vat']) when
   * the template has no row for a figure the version carries, or its formula holds no percentage
   * the system can rewrite.
   */
  fill(template: Buffer, invoice: InvoiceFill): Promise<{ file: Buffer; textCells: string[] }>;
}

export interface InvoiceTemplateRecord {
  id: string;
  contractId: string;
  storageKey: string;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  found: InvoiceTemplateLabelPlace[];
  missing: InvoiceTemplateLabel[];
  uploadedById: string | null;
  /** Empty when the uploader was removed. */
  uploadedByName: string;
  uploadedAt: Date;
}

/** The work-order facts of the invoice header. */
export interface InvoiceHeaderFacts {
  workOrderNumber: string;
  central: string | null;
  governorate: string | null;
  /** Names of the given sites, in the work order's order. */
  siteNames: string[];
}

export interface InvoiceTemplateRepository {
  contractExists(contractId: string): Promise<boolean>;
  /** Inserts the row and its event in one transaction. */
  insert(record: Omit<InvoiceTemplateRecord, 'uploadedByName'>): Promise<void>;
  /** The contract's latest upload, or null. */
  current(contractId: string): Promise<InvoiceTemplateRecord | null>;
  byId(templateId: string): Promise<InvoiceTemplateRecord | null>;
  /** The template a frozen version was issued with (null: none recorded); undefined: no such version. */
  versionTemplateId(certificateId: string, version: number): Promise<string | null | undefined>;
  headerFacts(projectId: string, siteIds: readonly string[]): Promise<InvoiceHeaderFacts | null>;
}
