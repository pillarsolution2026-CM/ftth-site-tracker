import { z } from 'zod';
import { normaliseInvoiceLabel } from './invoice-template.schemas.js';

/**
 * ADR-064 (Phase 5 part 5-C): the Word documents of a client certificate.
 *
 * Three document types; each has a Word (.docx) template uploaded once per contract by the admin,
 * already holding its fixed text (owner 2026-11-17, samples of certificate 71):
 * - warranty      «شهادة الضمان» (company letterhead);
 * - sectorLetter  «الخطاب لرئيس القطاع» (company letterhead);
 * - handover      «شهادة التسليم الابتدائي» (client letterhead).
 *
 * The system finds where to write from the words already in the template text (owner 2026-11-29
 * «ايوه»), never from markers. A PLACE is a label followed (after optional spaces, «:» and short
 * joining words such as «رقم» / «الأعمال رقم», at most 20 characters) by brackets «( … )» or a run
 * of dots «...» / «……» (2 or more). The value replaces what is inside the brackets (brackets kept)
 * or the dots. Every place of a label in the document is filled; a label with no brackets or dots
 * after it is left untouched. Contract number, the client's name and all other text stay as typed
 * in the template; date blanks («التاريخ في:», «يوم / الموافق») stay empty (filled by hand).
 *
 * A required label of the type that has no place in the template is reported to the admin by name
 * at upload (`missing`); such a template is still saved but its document cannot be made
 * (DOCUMENT_TEMPLATE_LABELS_MISSING) until a fixed template is uploaded.
 *
 * Output per issued certificate version and type: the system's filled Word; optionally an edited
 * Word uploaded back (download → edit → upload); then a frozen PDF made on the server from the
 * latest Word (the edited one when present, else the system's). Uploads and PDFs are append-only:
 * a new upload / a new PDF is a new row, the latest is current, old ones are kept.
 */

export const CERTIFICATE_DOCUMENT_TYPES = ['warranty', 'sectorLetter', 'handover'] as const;
export const CertificateDocumentTypeSchema = z.enum(CERTIFICATE_DOCUMENT_TYPES);
export type CertificateDocumentType = z.infer<typeof CertificateDocumentTypeSchema>;

/** Values the system writes; the text after each is what it matches (normalised). */
export const CERTIFICATE_DOCUMENT_LABELS = {
  /** certificate number, e.g. «(71)». Matches «المستخلص رقم», «بالمستخلص رقم», «بمستخلص الأعمال رقم». */
  certificateNumber: 'مستخلص',
  /** work order number, «أمر تكليف رقم (15)». */
  workOrder: 'أمر تكليف رقم',
  /** central name, «سنترال العوجة» / «بسنترال: العوجة». */
  central: 'سنترال',
  /** governorate of the work order, «محافظة شمال سيناء». */
  governorate: 'محافظة',
  /**
   * the certificate's site names joined by « – », «مواقع (ام شيحان)» / «لمواقع (…)». The singular
   * «موقع» is this label too, and the word follows the number of sites: see
   * CERTIFICATE_DOCUMENT_SITE_WORDS.
   */
  sites: 'مواقع',
  /** totals.totalBeforeVat in digits, thousands «,», 3 decimals: «بأجمالي قيمة (91,798.577)». */
  total: 'اجمالي قيمة',
} as const;
export type CertificateDocumentLabel = keyof typeof CERTIFICATE_DOCUMENT_LABELS;
export const CERTIFICATE_DOCUMENT_LABEL_KEYS = Object.keys(
  CERTIFICATE_DOCUMENT_LABELS,
) as CertificateDocumentLabel[];
export const CertificateDocumentLabelSchema = z.enum(
  CERTIFICATE_DOCUMENT_LABEL_KEYS as [CertificateDocumentLabel, ...CertificateDocumentLabel[]],
);

/**
 * Labels each type must contain (from the owner's samples). The certificate number in
 * «مستخلص … رقم (n)» is the bracket after «رقم»; a label not in a type's list is still filled when
 * present.
 */
export const CERTIFICATE_DOCUMENT_REQUIRED_LABELS: Record<
  CertificateDocumentType,
  readonly CertificateDocumentLabel[]
> = {
  warranty: ['certificateNumber', 'workOrder', 'governorate'],
  sectorLetter: ['certificateNumber', 'central', 'sites', 'total'],
  handover: ['certificateNumber', 'sites', 'central', 'governorate'],
};

/**
 * ADR-076 (owner 2026-12-08): the word of the `sites` label. A template may write the plural
 * «مواقع» (as before, also inside «لمواقع» / «بالمواقع» …) or the singular «موقع» as a word of its
 * own, alone or with «ب» / «ل» joined before it («موقع» / «بموقع» / «لموقع» / «في موقع»). Words
 * that only contain it («الموقع أدناه», «الموقعين», «موقعه») are not the label. When a document is
 * made, the word becomes «موقع» for one site and «مواقع» for two or more; the letters joined before
 * it stay. With no site the word stays as typed.
 */
export const CERTIFICATE_DOCUMENT_SITE_WORDS = { one: 'موقع', many: 'مواقع' } as const;

/** The sites word for `count` sites, or null (no site: the template's word stays). */
export function documentSiteWord(count: number): string | null {
  if (!Number.isInteger(count) || count <= 0) return null;
  return count === 1 ? CERTIFICATE_DOCUMENT_SITE_WORDS.one : CERTIFICATE_DOCUMENT_SITE_WORDS.many;
}

/** technical: size limit of an uploaded template or edited document. */
export const CERTIFICATE_DOCUMENT_MAX_BYTES = 5 * 1024 * 1024;

/**
 * Label matching: the invoice-template normalisation (spaces, hamza / alef, ة / ه, ى / ي) plus the
 * Persian letter forms Word fonts often store (ی → ي, ک → ك, ھ / ہ → ه).
 */
export function normaliseDocumentLabel(text: string): string {
  return normaliseInvoiceLabel(text.replace(/[یې]/g, 'ي').replace(/ک/g, 'ك').replace(/[ھہ]/g, 'ه'));
}

/** Total as written in the documents: thousands «,», exactly 3 decimals (half-up), e.g. 91,798.577. */
export function formatDocumentTotal(decimal: string): string {
  const negative = decimal.startsWith('-');
  const [intPartRaw = '0', fracRaw = ''] = (negative ? decimal.slice(1) : decimal).split('.');
  let digits = BigInt(intPartRaw + (fracRaw + '0000').slice(0, 4));
  digits = (digits + 5n) / 10n; // half-up to 3 decimals
  const text = digits.toString().padStart(4, '0');
  const intPart = text.slice(0, -3);
  const frac = text.slice(-3);
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${negative ? '-' : ''}${grouped}.${frac}`;
}

// ---------- templates (admin) ----------

/**
 * PUT /admin/contracts/:contractId/document-templates/:type (multipart `file`, .docx; admin);
 * GET /admin/contracts/:contractId/document-templates (all three, null when none).
 * A new upload replaces the type's template for documents made from then on.
 * 400 VALIDATION_FAILED with details.reason NOT_DOCX when the file is not a Word .docx.
 */
export const CertificateDocumentTemplateSchema = z.object({
  id: z.uuid(),
  contractId: z.uuid(),
  type: CertificateDocumentTypeSchema,
  fileName: z.string(),
  sizeBytes: z.number().int().min(1),
  uploadedAt: z.iso.datetime({ offset: true }),
  uploadedByName: z.string(),
  /** Labels found (each listed once). */
  found: z.array(CertificateDocumentLabelSchema),
  /** Required labels not found; empty = usable. */
  missing: z.array(CertificateDocumentLabelSchema),
});
export type CertificateDocumentTemplate = z.infer<typeof CertificateDocumentTemplateSchema>;

export const CertificateDocumentTemplatesResponseSchema = z.object({
  templates: z.object({
    warranty: CertificateDocumentTemplateSchema.nullable(),
    sectorLetter: CertificateDocumentTemplateSchema.nullable(),
    handover: CertificateDocumentTemplateSchema.nullable(),
  }),
});
export type CertificateDocumentTemplatesResponse = z.infer<
  typeof CertificateDocumentTemplatesResponseSchema
>;

// ---------- documents of a certificate ----------

/**
 * Base path: /projects/:projectId/certificates/:certificateId/documents (issued certificates only;
 * `?version=n`, default latest version).
 * - GET                      `certificates:read` → CertificateDocumentsResponse.
 * - GET  /:type.docx         `certificates:read` → the current Word (edited upload, else the
 *                            system's filled template).
 * - PUT  /:type.docx         `certificates:write`, multipart `file` (.docx) → the edited Word.
 * - POST /:type/pdf          `certificates:write` → freezes a PDF from the current Word; returns
 *                            CertificateDocumentStatus.
 * - GET  /:type.pdf          `certificates:read` → the latest frozen PDF (409 PDF_MISSING if none).
 *
 * `details.reason` of 409 CONFLICT: NOT_ISSUED, VERSION_NOT_FOUND, DOCUMENT_TEMPLATE_MISSING,
 * DOCUMENT_TEMPLATE_LABELS_MISSING (details.missing), PDF_MISSING. 503 CONVERTER_UNAVAILABLE when
 * the server cannot convert to PDF.
 */
export const CertificateDocumentsQuerySchema = z.object({
  version: z.coerce.number().int().min(1).optional(),
});
export type CertificateDocumentsQuery = z.infer<typeof CertificateDocumentsQuerySchema>;

export const CERTIFICATE_DOCUMENT_CONFLICT_REASONS = [
  'NOT_ISSUED',
  'VERSION_NOT_FOUND',
  'DOCUMENT_TEMPLATE_MISSING',
  'DOCUMENT_TEMPLATE_LABELS_MISSING',
  'PDF_MISSING',
] as const;
export type CertificateDocumentConflictReason =
  (typeof CERTIFICATE_DOCUMENT_CONFLICT_REASONS)[number];

export const CertificateDocumentStatusSchema = z.object({
  type: CertificateDocumentTypeSchema,
  /** The contract's template for this type is present and has every required label. */
  templateReady: z.boolean(),
  /** Required labels missing from the template (empty when ready or absent). */
  templateMissing: z.array(CertificateDocumentLabelSchema),
  /** Latest edited Word uploaded for this version, or null (the system's Word is used). */
  edited: z
    .object({
      fileName: z.string(),
      uploadedAt: z.iso.datetime({ offset: true }),
      uploadedByName: z.string(),
    })
    .nullable(),
  /** Latest frozen PDF, or null. `fromEdited` = made from an edited upload. */
  pdf: z
    .object({
      createdAt: z.iso.datetime({ offset: true }),
      createdByName: z.string(),
      fromEdited: z.boolean(),
      sha256: z.string().regex(/^[0-9a-f]{64}$/),
    })
    .nullable(),
});
export type CertificateDocumentStatus = z.infer<typeof CertificateDocumentStatusSchema>;

export const CertificateDocumentsResponseSchema = z.object({
  version: z.number().int().min(1),
  documents: z.array(CertificateDocumentStatusSchema),
});
export type CertificateDocumentsResponse = z.infer<typeof CertificateDocumentsResponseSchema>;
