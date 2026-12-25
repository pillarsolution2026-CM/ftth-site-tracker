import { z } from 'zod';
import { CurrencyCodeSchema, DecimalStringSchema } from '../common/decimal.js';
import { DateInputSchema, freeText, IdInputSchema } from '../common/safe-input.js';
import { WorkTypeSchema } from '../work-orders/work-order.schemas.js';
import {
  CERTIFICATE_SCOPE_LIMITS,
  CERTIFICATE_REASON_MAX_LENGTH,
  CertificateOptionCabinetSchema,
  CertificateOptionElementSchema,
  CertificateSectionTotalSchema,
  CertificateVersionEntrySchema,
} from './certificate.schemas.js';

/**
 * Contractor certificate (مستخلص المقاول), ADR-063, owner 2026-11-28.
 *
 * - Independent of the client certificate, made any time by the PM or the admin: pick the
 *   contractor and the cabinets / Main elements; it takes all of that contractor's ACCEPTED work
 *   (lines recorded on him, ADR-052) not yet in a contractor certificate.
 * - Priced at HIS price in force on the day the work was done (ADR-052 P3-5, ADR-057), so an item
 *   whose price changed inside one certificate has one row per price.
 * - Its own numbering per contractor per contract: 1, 2, 3 … no gaps.
 * - No deductions (retention, materials, advances): the works value only.
 * - Fixed system layout, Excel + PDF; the contractor sees it from his account. It shows where the
 *   work is (work order, site, cabinets) and the supervisors — also to the contractor (owner
 *   2026-11-28: changes P3-3 for the certificate only).
 * - Like the client certificate it is never cancelled; edits after issue are new versions under
 *   the same number (no final step: a revision with a reason stays allowed; part 6 plan 2026-11-30).
 * - Part 6 plan (2026-11-30): planning (التخطيط) recorded on him is never picked; it comes
 *   automatically with its drawing — a drawing is covered when one of his lines in it is taken, or
 *   when a picked cabinet / Main element is drawn in it (so a contractor who only did the planning
 *   is paid too). His accepted work outside every zone of the picked sites stops the issue
 *   (OUTSIDE_ZONE_WORK). A line in an issued contractor certificate locks its review decision
 *   (LINE_IN_CERTIFICATE), like the client certificate. No missing-planning warning here.
 */

export const CONTRACTOR_CERTIFICATE_STATUSES = ['draft', 'issued'] as const;
export const ContractorCertificateStatusSchema = z.enum(CONTRACTOR_CERTIFICATE_STATUSES);
export type ContractorCertificateStatus = z.infer<typeof ContractorCertificateStatusSchema>;

export const ContractorCertificateScopeSchema = z
  .object({
    siteIds: z.array(IdInputSchema).min(1).max(CERTIFICATE_SCOPE_LIMITS.sites),
    cabinets: z
      .array(z.object({ siteId: IdInputSchema, cabinetName: z.string().trim().min(1).max(64) }))
      .max(CERTIFICATE_SCOPE_LIMITS.cabinets)
      .default([]),
    mainElementFeatureIds: z
      .array(IdInputSchema)
      .max(CERTIFICATE_SCOPE_LIMITS.elements)
      .default([]),
  })
  .superRefine((scope, ctx) => {
    if (scope.cabinets.length + scope.mainElementFeatureIds.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['cabinets'], message: 'Pick a cabinet or an element' });
    }
    const sites = new Set(scope.siteIds);
    if (sites.size !== scope.siteIds.length) {
      ctx.addIssue({ code: 'custom', path: ['siteIds'], message: 'A site appears twice' });
    }
    const keys = new Set<string>();
    scope.cabinets.forEach((cabinet, index) => {
      if (!sites.has(cabinet.siteId)) {
        ctx.addIssue({
          code: 'custom',
          path: ['cabinets', index, 'siteId'],
          message: 'The cabinet’s site is not in the certificate',
        });
      }
      const key = `${cabinet.siteId}:${cabinet.cabinetName}`;
      if (keys.has(key)) {
        ctx.addIssue({
          code: 'custom',
          path: ['cabinets', index],
          message: 'A cabinet appears twice',
        });
      }
      keys.add(key);
    });
    if (new Set(scope.mainElementFeatureIds).size !== scope.mainElementFeatureIds.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['mainElementFeatureIds'],
        message: 'An element appears twice',
      });
    }
  });
export type ContractorCertificateScope = z.infer<typeof ContractorCertificateScopeSchema>;

const ExpectedVersionSchema = z.number().int().min(1);

/** POST /projects/:projectId/contractor-certificates — a new draft. */
export const CreateContractorCertificateRequestSchema = z.strictObject({
  contractorId: z.uuid(),
  scope: ContractorCertificateScopeSchema,
});
export type CreateContractorCertificateRequest = z.infer<
  typeof CreateContractorCertificateRequestSchema
>;

export const UpdateContractorCertificateDraftRequestSchema = z.strictObject({
  scope: ContractorCertificateScopeSchema,
  expectedVersion: ExpectedVersionSchema,
});
export type UpdateContractorCertificateDraftRequest = z.infer<
  typeof UpdateContractorCertificateDraftRequestSchema
>;

export const IssueContractorCertificateRequestSchema = z.strictObject({
  issueDate: DateInputSchema,
  expectedVersion: ExpectedVersionSchema,
});
export type IssueContractorCertificateRequest = z.infer<
  typeof IssueContractorCertificateRequestSchema
>;

export const ReviseContractorCertificateRequestSchema = z.strictObject({
  scope: ContractorCertificateScopeSchema,
  issueDate: z.iso.date().optional(),
  reason: freeText(CERTIFICATE_REASON_MAX_LENGTH),
  expectedVersion: ExpectedVersionSchema,
});
export type ReviseContractorCertificateRequest = z.infer<
  typeof ReviseContractorCertificateRequestSchema
>;

/**
 * `details.reason` of 409 CONFLICT: VERSION_CHANGED, NOT_DRAFT, NOT_ISSUED, NOTHING_TO_INVOICE,
 * CONTRACTOR_NOT_REGISTERED (not on this work order), SITE_NOT_IN_WORK_ORDER, CABINET_NOT_FOUND,
 * ELEMENT_NOT_FOUND, OUTSIDE_ZONE_WORK (his accepted work outside every zone; details: the
 * elements; blocks issue and revisions), OVERLAPS_DRAFT (another open draft of the SAME contractor
 * on this work order holds a pick), VERSION_NOT_FOUND (a file of a version above the latest).
 */
export const CONTRACTOR_CERTIFICATE_CONFLICT_REASONS = [
  'VERSION_CHANGED',
  'NOT_DRAFT',
  'NOT_ISSUED',
  'NOTHING_TO_INVOICE',
  'CONTRACTOR_NOT_REGISTERED',
  'SITE_NOT_IN_WORK_ORDER',
  'CABINET_NOT_FOUND',
  'ELEMENT_NOT_FOUND',
  'OUTSIDE_ZONE_WORK',
  'OVERLAPS_DRAFT',
  'VERSION_NOT_FOUND',
] as const;
export type ContractorCertificateConflictReason =
  (typeof CONTRACTOR_CERTIFICATE_CONFLICT_REASONS)[number];

// ---------- outputs ----------

/**
 * Sheet «مستخلص المقاول»: one row per item, scope and price (two rows when his price changed inside
 * the certificate, or when he holds two scopes of the item), in the order civil, installation,
 * planning, then work-order line, then scope, then price.
 */
export const ContractorCertificateLineSchema = z.object({
  workOrderItemId: z.uuid(),
  code: z.string(),
  description: z.string(),
  /**
   * ADR-093 (user test 2026-12-23, item 15): the scope of his contractor line as it was typed
   * («لحام البوكس»); null = the whole line. Rows frozen before ADR-093 have none.
   */
  scope: z.string().nullable().default(null),
  unit: z.string(),
  workType: WorkTypeSchema,
  quantity: DecimalStringSchema,
  unitPrice: DecimalStringSchema,
  /** quantity × unitPrice, exact. */
  lineTotal: DecimalStringSchema,
});
export type ContractorCertificateLine = z.infer<typeof ContractorCertificateLineSchema>;

/** Where a detail row belongs: a cabinet, the Main drawing («رئيسي») or planning («التخطيط»). */
export const CONTRACTOR_CERTIFICATE_PLACES = ['cabinet', 'main', 'planning'] as const;
export const ContractorCertificatePlaceSchema = z.enum(CONTRACTOR_CERTIFICATE_PLACES);
export type ContractorCertificatePlace = z.infer<typeof ContractorCertificatePlaceSchema>;

/**
 * Sheet «تفصيل حسب الكابينة»: where the work is and who recorded it. One row per place, item,
 * price and supervisor. The rows of an item and price add up to its line.
 */
export const ContractorCertificateDetailLineSchema = ContractorCertificateLineSchema.extend({
  place: ContractorCertificatePlaceSchema,
  siteId: z.uuid(),
  siteName: z.string(),
  /** The cabinet's name as picked; null unless `place` is cabinet. */
  cabinetName: z.string().nullable(),
  supervisorName: z.string(),
});
export type ContractorCertificateDetailLine = z.infer<typeof ContractorCertificateDetailLineSchema>;

/** The header of the printed certificate; frozen with each version, live on a draft. */
export const ContractorCertificateHeaderSchema = z.object({
  contractNumber: z.string(),
  contractName: z.string().nullable(),
  contractorName: z.string(),
  workOrderNumber: z.string(),
  central: z.string().nullable(),
  governorate: z.string().nullable(),
  siteNames: z.array(z.string()),
  cabinetNames: z.array(z.string()),
  supervisorNames: z.array(z.string()),
});
export type ContractorCertificateHeader = z.infer<typeof ContractorCertificateHeaderSchema>;

export const ContractorCertificateChecksSchema = z.object({
  /** His accepted, not yet invoiced work on Secondary elements outside every zone (error). */
  outsideZone: z.array(
    z.object({
      featureId: z.uuid(),
      featureType: z.string(),
      featureCode: z.string().nullable(),
      siteId: z.uuid(),
      accepted: DecimalStringSchema,
    }),
  ),
});
export type ContractorCertificateChecks = z.infer<typeof ContractorCertificateChecksSchema>;

export const ContractorCertificateSchema = z.object({
  id: z.uuid(),
  contractId: z.uuid(),
  projectId: z.uuid(),
  contractorId: z.uuid(),
  /** Next number of this contractor on this contract, given at issue; null on a draft. */
  number: z.number().int().min(1).nullable(),
  status: ContractorCertificateStatusSchema,
  version: z.number().int().min(1),
  issueDate: z.iso.date().nullable(),
  scope: ContractorCertificateScopeSchema,
  currency: CurrencyCodeSchema,
  header: ContractorCertificateHeaderSchema,
  lines: z.array(ContractorCertificateLineSchema),
  detail: z.array(ContractorCertificateDetailLineSchema),
  /** One per work type present, in the order civil, installation, planning. */
  sections: z.array(CertificateSectionTotalSchema),
  /** Σ line totals, exact: the works value, no deductions. */
  total: DecimalStringSchema,
  /** Live checks (on an issued one: of a revision of the same scope). */
  checks: ContractorCertificateChecksSchema,
  history: z.array(CertificateVersionEntrySchema),
  createdAt: z.iso.datetime({ offset: true }),
  issuedAt: z.iso.datetime({ offset: true }).nullable(),
});
export type ContractorCertificate = z.infer<typeof ContractorCertificateSchema>;

export const ContractorCertificateSummarySchema = ContractorCertificateSchema.pick({
  id: true,
  contractorId: true,
  number: true,
  status: true,
  version: true,
  issueDate: true,
  currency: true,
  total: true,
  createdAt: true,
}).extend({ contractorName: z.string(), lineCount: z.number().int().min(0) });
export type ContractorCertificateSummary = z.infer<typeof ContractorCertificateSummarySchema>;

/** GET /projects/:projectId/contractor-certificates */
export const ContractorCertificateListResponseSchema = z.object({
  items: z.array(ContractorCertificateSummarySchema),
});
export type ContractorCertificateListResponse = z.infer<
  typeof ContractorCertificateListResponseSchema
>;

// ---------- what can be picked ----------

/** GET …/contractor-certificates/options[?contractorId=] */
export const ContractorCertificateOptionsQuerySchema = z.object({
  contractorId: z.uuid().optional(),
});
export type ContractorCertificateOptionsQuery = z.infer<
  typeof ContractorCertificateOptionsQuerySchema
>;

/**
 * `contractors`: everyone registered on the work order. The rest describes the asked contractor's
 * accepted work not yet in a contractor certificate (all flags false without `contractorId`).
 */
export const ContractorCertificateOptionsResponseSchema = z.object({
  contractors: z.array(z.object({ id: z.uuid(), name: z.string() })),
  sites: z.array(z.object({ id: z.uuid(), name: z.string() })),
  cabinets: z.array(CertificateOptionCabinetSchema.extend({ planningOpen: z.boolean() })),
  mainElements: z.array(CertificateOptionElementSchema.extend({ planningOpen: z.boolean() })),
});
export type ContractorCertificateOptionsResponse = z.infer<
  typeof ContractorCertificateOptionsResponseSchema
>;

// ---------- files ----------

/**
 * GET …/contractor-certificates/:certificateId/certificate.{xlsx|pdf}[?version=n] (issued only; the
 * latest version by default) and, for the contractor,
 * GET /contractor/me/certificates/:certificateId/certificate.{xlsx|pdf} (latest version only).
 * Made from the frozen version. The PDF is made once per version, then served as stored. No
 * converter → 503 CONVERTER_UNAVAILABLE.
 */
export const CONTRACTOR_CERTIFICATE_FILE_FORMATS = ['xlsx', 'pdf'] as const;
export const ContractorCertificateFileFormatSchema = z.enum(CONTRACTOR_CERTIFICATE_FILE_FORMATS);
export type ContractorCertificateFileFormat = z.infer<typeof ContractorCertificateFileFormatSchema>;

export const ContractorCertificateFileQuerySchema = z.object({
  version: z.coerce.number().int().min(1).optional(),
});
export type ContractorCertificateFileQuery = z.infer<typeof ContractorCertificateFileQuerySchema>;

export function contractorCertificateFileName(
  certificateNumber: number,
  version: number,
  format: ContractorCertificateFileFormat,
): string {
  return `contractor-certificate-${String(certificateNumber)}-v${String(version)}.${format}`;
}

// ---------- the contractor's own view ----------

/** GET /contractor/me/certificates — issued ones only, latest version, newest first. */
export const ContractorOwnCertificateSummarySchema = z.object({
  id: z.uuid(),
  number: z.number().int().min(1),
  version: z.number().int().min(1),
  issueDate: z.iso.date(),
  contractNumber: z.string(),
  workOrderNumber: z.string(),
  currency: CurrencyCodeSchema,
  total: DecimalStringSchema,
});
export type ContractorOwnCertificateSummary = z.infer<typeof ContractorOwnCertificateSummarySchema>;

export const ContractorOwnCertificateListResponseSchema = z.object({
  items: z.array(ContractorOwnCertificateSummarySchema),
});
export type ContractorOwnCertificateListResponse = z.infer<
  typeof ContractorOwnCertificateListResponseSchema
>;

/**
 * GET /contractor/me/certificates/:certificateId — the frozen latest version. No scope, checks,
 * revision history or author names; the supervisors are shown (owner 2026-11-28).
 */
export const ContractorOwnCertificateSchema = ContractorOwnCertificateSummarySchema.extend({
  header: ContractorCertificateHeaderSchema,
  lines: z.array(ContractorCertificateLineSchema),
  detail: z.array(ContractorCertificateDetailLineSchema),
  sections: z.array(CertificateSectionTotalSchema),
});
export type ContractorOwnCertificate = z.infer<typeof ContractorOwnCertificateSchema>;
