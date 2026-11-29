import { z } from 'zod';

/**
 * The works invoice (فاتورة الأعمال) of a client certificate is written on the CLIENT'S OWN Excel,
 * uploaded EMPTY once per contract (ADR-063 part 5-A, owner 2026-11-28 «موافق»):
 * - the system finds where to write from the labels already in the file (no markers), tolerant of
 *   small text variations (spaces, hamza / alef forms, «آ» vs «اً», colons, brackets);
 * - a label it cannot find is reported to the admin by name; the invoice cannot be made until the
 *   template is fixed (TEMPLATE_LABELS_MISSING);
 * - code, description, unit, quantity, unit price and line total are written from the FROZEN
 *   certificate version (never from lookups inside the file); the client's total / علاوة / VAT
 *   formulas are kept and their ranges follow the written rows;
 * - planning (التخطيط) lines get their own section, added by the system under civil and
 *   installations, only when the certificate has them (owner 2026-11-29); the template needs no
 *   label for it;
 * - the file must open in Excel without a repair message.
 */

/** The labels the system looks for, and the Arabic text it matches (normalised). */
export const INVOICE_TEMPLATE_LABELS = {
  invoiceNumber: 'فاتورة رقم',
  workOrder: 'أمر تكليف',
  site: 'موقع',
  date: 'بتاريخ',
  central: 'سنترال',
  civilSection: 'أولاً: الأعمال المدنية',
  installationSection: 'ثانياً: التركيبات',
  total: 'الاجمالي',
} as const;
export type InvoiceTemplateLabel = keyof typeof INVOICE_TEMPLATE_LABELS;
export const INVOICE_TEMPLATE_LABEL_KEYS = Object.keys(
  INVOICE_TEMPLATE_LABELS,
) as InvoiceTemplateLabel[];
export const InvoiceTemplateLabelSchema = z.enum(
  INVOICE_TEMPLATE_LABEL_KEYS as [InvoiceTemplateLabel, ...InvoiceTemplateLabel[]],
);

/** Title of the section the system adds for planning lines. */
export const INVOICE_PLANNING_SECTION_TITLE = 'ثالثاً: أعمال التخطيط';

/** technical: the uploaded template's size limit. */
export const INVOICE_TEMPLATE_MAX_BYTES = 5 * 1024 * 1024;

/** Where a label was found (sheet name and A1 cell), for the admin's check. */
export const InvoiceTemplateLabelPlaceSchema = z.object({
  label: InvoiceTemplateLabelSchema,
  sheet: z.string(),
  cell: z.string(),
});

/**
 * PUT /contracts/:contractId/invoice-template (multipart `file`, .xlsx; admin) and
 * GET /contracts/:contractId/invoice-template (null body field when none). A new upload replaces
 * the template for certificates issued from then on; a certificate version keeps the template it
 * was issued with.
 */
export const InvoiceTemplateSchema = z.object({
  id: z.uuid(),
  contractId: z.uuid(),
  fileName: z.string(),
  sizeBytes: z.number().int().min(1),
  uploadedAt: z.iso.datetime({ offset: true }),
  uploadedByName: z.string(),
  found: z.array(InvoiceTemplateLabelPlaceSchema),
  /** Labels not found; empty = the template is usable. */
  missing: z.array(InvoiceTemplateLabelSchema),
});
export type InvoiceTemplate = z.infer<typeof InvoiceTemplateSchema>;

export const InvoiceTemplateResponseSchema = z.object({
  template: InvoiceTemplateSchema.nullable(),
});
export type InvoiceTemplateResponse = z.infer<typeof InvoiceTemplateResponseSchema>;

/**
 * GET /projects/:projectId/certificates/:certificateId/invoice.xlsx?version=n
 * (`certificates:read`; issued certificates only; default = latest version).
 *
 * `details.reason` of 409 CONFLICT:
 * - NOT_ISSUED: drafts have no invoice file.
 * - TEMPLATE_MISSING: the contract has no invoice template.
 * - TEMPLATE_LABELS_MISSING: the template lacks labels (details.missing).
 * - VERSION_NOT_FOUND: no such version of the certificate.
 */
export const InvoiceFileQuerySchema = z.object({
  version: z.coerce.number().int().min(1).optional(),
});
export type InvoiceFileQuery = z.infer<typeof InvoiceFileQuerySchema>;

export const INVOICE_FILE_CONFLICT_REASONS = [
  'NOT_ISSUED',
  'TEMPLATE_MISSING',
  'TEMPLATE_LABELS_MISSING',
  'VERSION_NOT_FOUND',
] as const;
export type InvoiceFileConflictReason = (typeof INVOICE_FILE_CONFLICT_REASONS)[number];

/** Label matching: the same text after removing spaces, tatweel, colons, brackets and dots, with
 * alef / hamza forms and «آ» / «اً» unified. */
export function normaliseInvoiceLabel(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/[ـ\s:()（）[\].،,\-_]/g, '')
    .replace(/[ً-ْ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه');
}

/** True when the cell text holds the label (the cell may also hold a value, e.g. «أمر تكليف : 13»). */
export function cellHasInvoiceLabel(cellText: string, label: InvoiceTemplateLabel): boolean {
  return normaliseInvoiceLabel(cellText).includes(
    normaliseInvoiceLabel(INVOICE_TEMPLATE_LABELS[label]),
  );
}
