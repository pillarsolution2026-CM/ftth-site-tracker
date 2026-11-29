import { z } from 'zod';
import { CurrencyCodeSchema, DecimalStringSchema } from '../common/decimal.js';
import { WorkTypeSchema } from '../work-orders/work-order.schemas.js';
import { CERTIFICATE_SCOPE_LIMITS, CERTIFICATE_REASON_MAX_LENGTH } from './certificate.schemas.js';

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
 *   the same number (ASSUMPTION: no final step agreed for it yet).
 */

export const CONTRACTOR_CERTIFICATE_STATUSES = ['draft', 'issued'] as const;
export const ContractorCertificateStatusSchema = z.enum(CONTRACTOR_CERTIFICATE_STATUSES);
export type ContractorCertificateStatus = z.infer<typeof ContractorCertificateStatusSchema>;

export const ContractorCertificateScopeSchema = z
  .object({
    siteIds: z.array(z.uuid()).min(1).max(CERTIFICATE_SCOPE_LIMITS.sites),
    cabinets: z
      .array(z.object({ siteId: z.uuid(), cabinetName: z.string().trim().min(1).max(64) }))
      .max(CERTIFICATE_SCOPE_LIMITS.cabinets)
      .default([]),
    mainElementFeatureIds: z.array(z.uuid()).max(CERTIFICATE_SCOPE_LIMITS.elements).default([]),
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
  issueDate: z.iso.date(),
  expectedVersion: ExpectedVersionSchema,
});
export type IssueContractorCertificateRequest = z.infer<
  typeof IssueContractorCertificateRequestSchema
>;

export const ReviseContractorCertificateRequestSchema = z.strictObject({
  scope: ContractorCertificateScopeSchema,
  issueDate: z.iso.date().optional(),
  reason: z.string().trim().min(1).max(CERTIFICATE_REASON_MAX_LENGTH),
  expectedVersion: ExpectedVersionSchema,
});
export type ReviseContractorCertificateRequest = z.infer<
  typeof ReviseContractorCertificateRequestSchema
>;

/**
 * `details.reason` of 409 CONFLICT: VERSION_CHANGED, NOT_DRAFT, NOT_ISSUED, NOTHING_TO_INVOICE,
 * CONTRACTOR_NOT_REGISTERED (not on this work order), SITE_NOT_IN_WORK_ORDER, CABINET_NOT_FOUND,
 * ELEMENT_NOT_FOUND, OVERLAPS_DRAFT.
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
  'OVERLAPS_DRAFT',
] as const;
export type ContractorCertificateConflictReason =
  (typeof CONTRACTOR_CERTIFICATE_CONFLICT_REASONS)[number];

// ---------- outputs ----------

/** Sheet 1: one row per item and price (two rows when his price changed inside the certificate). */
export const ContractorCertificateLineSchema = z.object({
  workOrderItemId: z.uuid(),
  code: z.string(),
  description: z.string(),
  unit: z.string(),
  workType: WorkTypeSchema,
  quantity: DecimalStringSchema,
  unitPrice: DecimalStringSchema,
  lineTotal: DecimalStringSchema,
});
export type ContractorCertificateLine = z.infer<typeof ContractorCertificateLineSchema>;

/** Sheet «تفصيل حسب الكابينة»: where the work is and who recorded it. */
export const ContractorCertificateDetailLineSchema = ContractorCertificateLineSchema.extend({
  siteName: z.string(),
  /** The cabinet's name; null for work on a Main route. */
  cabinetName: z.string().nullable(),
  supervisorName: z.string(),
});
export type ContractorCertificateDetailLine = z.infer<typeof ContractorCertificateDetailLineSchema>;

export const ContractorCertificateSchema = z.object({
  id: z.uuid(),
  contractId: z.uuid(),
  projectId: z.uuid(),
  contractorId: z.uuid(),
  contractorName: z.string(),
  /** Next number of this contractor on this contract, given at issue; null on a draft. */
  number: z.number().int().min(1).nullable(),
  status: ContractorCertificateStatusSchema,
  version: z.number().int().min(1),
  issueDate: z.iso.date().nullable(),
  scope: ContractorCertificateScopeSchema,
  currency: CurrencyCodeSchema,
  lines: z.array(ContractorCertificateLineSchema),
  detail: z.array(ContractorCertificateDetailLineSchema),
  supervisorNames: z.array(z.string()),
  /** Σ line totals, exact: the works value, no deductions. */
  total: DecimalStringSchema,
  createdAt: z.iso.datetime({ offset: true }),
  issuedAt: z.iso.datetime({ offset: true }).nullable(),
});
export type ContractorCertificate = z.infer<typeof ContractorCertificateSchema>;
