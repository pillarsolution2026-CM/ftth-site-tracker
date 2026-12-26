import { z } from 'zod';
import {
  CurrencyCodeSchema,
  Decimal4StringSchema,
  DecimalStringSchema,
} from '../common/decimal.js';
import { DateInputSchema, freeText, IdInputSchema } from '../common/safe-input.js';
import { STAGE_STEPS } from '../asbuilt/drawing-stages.js';
import { RouteEndsSchema } from '../design/element-name.js';
import { ElementStageSchema } from '../execution/element-state.schemas.js';
import { cabinetNameKey } from '../cad/text-roles.js';
import { addExact, percentOfExact } from '../common/exact-decimal.js';
import { WORK_TYPES, WorkTypeSchema, type WorkType } from '../work-orders/work-order.schemas.js';

/**
 * Client certificate (مستخلص العميل), ADR-063, owner 2026-11-28.
 *
 * Lifecycle: draft (pick the scope, review, edit or delete; no number) → issue (next number of the
 * CONTRACT, no gaps; quantities, prices and totals frozen as version 1; the documents are made) →
 * edits after issue are new frozen versions under the SAME number, with a reason → the client's
 * approval is recorded (quantity per item; what he cut stays «مخصوم من العميل») → final. A
 * certificate is never cancelled. PM or admin only (`certificates:write`).
 *
 * Scope: sites of the work order; Secondary cabinets as a whole (civil, installations or both);
 * any element of the Main (General) drawing by choice — route, room, joint… (owner 2026-11-29).
 * A Secondary element belongs to the cabinet written on it (box) or to the cabinet whose zone holds
 * it (`attrs.zoneCabinet`, see feature-reading.schemas.ts); accepted work on a Secondary element
 * outside every zone blocks the issue (OUTSIDE_ZONE_WORK) so it is not forgotten (owner 2026-11-29).
 * التخطيط (planning) is never picked: a certificate that takes work of a drawing takes with it all
 * accepted, not-yet-invoiced planning of that drawing; none → a warning the PM confirms at issue
 * (PLANNING_MISSING, owner 2026-11-29). It takes every ACCEPTED quantity not yet invoiced in that scope, up to the
 * work-order quantity; no period, an issue date only. Client cuts come back only when added here.
 *
 * ADR-097: only what is finished enters a certificate. A Secondary cabinet enters whole: its civil
 * when the civil of every box path and its base is finished, its installations likewise; a General
 * element when its stage is finished. Finished = `buildDrawingState` on accepted work only. The
 * boxes and رينج of its cabinets are numbered in the certificate (`certificate-numbers.ts`).
 *
 * Money: exact decimals, no rounding anywhere in the calculation (only the display rounds: lines 2
 * decimals, totals 3). Totals: works (per section) → علاوة (only when the contract has one; its
 * terms are not designed yet) → VAT % of the contract → grand total. No payment terms (90/10,
 * guarantee, penalties): the certificate carries the works value only.
 */

export const CERTIFICATE_STATUSES = ['draft', 'issued', 'client_approved'] as const;
export const CertificateStatusSchema = z.enum(CERTIFICATE_STATUSES);
export type CertificateStatus = z.infer<typeof CertificateStatusSchema>;

/** Which work of a cabinet or route the certificate takes. */
export const CERTIFICATE_PARTS = ['civil', 'installation', 'both'] as const;
export const CertificatePartSchema = z.enum(CERTIFICATE_PARTS);
export type CertificatePart = z.infer<typeof CertificatePartSchema>;

/** technical limits of one scope. */
export const CERTIFICATE_SCOPE_LIMITS = {
  sites: 500,
  cabinets: 2000,
  elements: 5000,
  cuts: 5000,
  numbers: 20000,
};
/** Of what holds one cabinet or element, this many are named; the count says the rest. */
export const CERTIFICATE_HOLDING_SHOWN = 50;
export const CERTIFICATE_REASON_MAX_LENGTH = 2000;

const CabinetNameSchema = z.string().trim().min(1).max(64);

/** A Secondary cabinet, whole, by its site and its name in the drawing (e.g. «1-4»). */
export const CertificateCabinetSchema = z.object({
  siteId: IdInputSchema,
  cabinetName: CabinetNameSchema,
  part: CertificatePartSchema,
});
export type CertificateCabinet = z.infer<typeof CertificateCabinetSchema>;

/** Any element of a Main (General) drawing (route, room, joint…), chosen one by one. */
export const CertificateMainElementSchema = z.object({
  featureId: IdInputSchema,
  part: CertificatePartSchema,
});
export type CertificateMainElement = z.infer<typeof CertificateMainElementSchema>;

/** A quantity the client cut earlier, added back to this certificate by choice. */
export const CertificateCutAddBackSchema = z.object({
  workOrderItemId: IdInputSchema,
  quantity: Decimal4StringSchema.refine((value) => !/^0(\.0+)?$/.test(value), 'Must be > 0'),
});
export type CertificateCutAddBack = z.infer<typeof CertificateCutAddBackSchema>;

/**
 * ADR-097: the As-Built number of a box («1-4/3» → 3) or a رينج («R2» → 2), written by hand in the
 * certificate. What is left out keeps the proposed number.
 */
export const CertificateNumberEditSchema = z.object({
  featureId: IdInputSchema,
  number: z.number().int().min(1).max(9999),
});
export type CertificateNumberEdit = z.infer<typeof CertificateNumberEditSchema>;
const NumberEditsSchema = z
  .array(CertificateNumberEditSchema)
  .max(CERTIFICATE_SCOPE_LIMITS.numbers)
  .refine((edits) => new Set(edits.map((edit) => edit.featureId)).size === edits.length, {
    message: 'An element appears twice',
  });

export const CertificateScopeSchema = z
  .object({
    siteIds: z.array(IdInputSchema).min(1).max(CERTIFICATE_SCOPE_LIMITS.sites),
    cabinets: z.array(CertificateCabinetSchema).max(CERTIFICATE_SCOPE_LIMITS.cabinets).default([]),
    mainElements: z
      .array(CertificateMainElementSchema)
      .max(CERTIFICATE_SCOPE_LIMITS.elements)
      .default([]),
    addClientCuts: z
      .array(CertificateCutAddBackSchema)
      .max(CERTIFICATE_SCOPE_LIMITS.cuts)
      .default([]),
  })
  .superRefine((scope, ctx) => {
    if (scope.cabinets.length + scope.mainElements.length + scope.addClientCuts.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['cabinets'],
        message: 'Pick a cabinet, an element or a cut',
      });
    }
    if (new Set(scope.siteIds).size !== scope.siteIds.length) {
      ctx.addIssue({ code: 'custom', path: ['siteIds'], message: 'A site appears twice' });
    }
    const sites = new Set(scope.siteIds);
    const cabinetKeys = new Set<string>();
    scope.cabinets.forEach((cabinet, index) => {
      if (!sites.has(cabinet.siteId)) {
        ctx.addIssue({
          code: 'custom',
          path: ['cabinets', index, 'siteId'],
          message: 'The cabinet’s site is not in the certificate',
        });
      }
      const key = `${cabinet.siteId.toLowerCase()}:${cabinetNameKey(cabinet.cabinetName)}`;
      if (cabinetKeys.has(key)) {
        ctx.addIssue({
          code: 'custom',
          path: ['cabinets', index],
          message: 'A cabinet appears twice',
        });
      }
      cabinetKeys.add(key);
    });
    if (
      new Set(scope.mainElements.map((element) => element.featureId)).size !==
      scope.mainElements.length
    ) {
      ctx.addIssue({ code: 'custom', path: ['mainElements'], message: 'An element appears twice' });
    }
    if (
      new Set(scope.addClientCuts.map((cut) => cut.workOrderItemId)).size !==
      scope.addClientCuts.length
    ) {
      ctx.addIssue({ code: 'custom', path: ['addClientCuts'], message: 'An item appears twice' });
    }
  });
export type CertificateScope = z.infer<typeof CertificateScopeSchema>;

const ExpectedVersionSchema = z.number().int().min(1);
const ReasonSchema = freeText(CERTIFICATE_REASON_MAX_LENGTH);

/** POST /projects/:projectId/certificates — a new draft. */
export const CreateCertificateRequestSchema = z.strictObject({ scope: CertificateScopeSchema });
export type CreateCertificateRequest = z.infer<typeof CreateCertificateRequestSchema>;

/** PUT /projects/:projectId/certificates/:certificateId/scope — drafts only. */
export const UpdateCertificateDraftRequestSchema = z.strictObject({
  scope: CertificateScopeSchema,
  expectedVersion: ExpectedVersionSchema,
});
export type UpdateCertificateDraftRequest = z.infer<typeof UpdateCertificateDraftRequestSchema>;

/** POST …/certificates/:certificateId/issue — gives the next number and freezes version 1. */
export const IssueCertificateRequestSchema = z.strictObject({
  issueDate: DateInputSchema,
  /** The PM saw that a drawing of the certificate has no accepted planning, and goes on. */
  confirmNoPlanning: z.boolean().default(false),
  expectedVersion: ExpectedVersionSchema,
});
export type IssueCertificateRequest = z.infer<typeof IssueCertificateRequestSchema>;

/** POST …/certificates/:certificateId/revisions — an issued certificate, new version, same number. */
export const ReviseCertificateRequestSchema = z.strictObject({
  scope: CertificateScopeSchema,
  issueDate: DateInputSchema.optional(),
  confirmNoPlanning: z.boolean().default(false),
  /** Changed numbers; the others keep what the previous version gave them. */
  numbers: NumberEditsSchema.default([]),
  reason: ReasonSchema,
  expectedVersion: ExpectedVersionSchema,
});
export type ReviseCertificateRequest = z.infer<typeof ReviseCertificateRequestSchema>;

/** PUT …/certificates/:certificateId/numbers — drafts only; replaces the numbers written by hand. */
export const SaveCertificateNumbersRequestSchema = z.strictObject({
  numbers: NumberEditsSchema,
  expectedVersion: ExpectedVersionSchema,
});
export type SaveCertificateNumbersRequest = z.infer<typeof SaveCertificateNumbersRequestSchema>;

/**
 * POST …/certificates/:certificateId/client-approval — final. Items left out are approved in full;
 * a lower quantity is the client's cut on that item («مخصوم من العميل»).
 */
export const RecordClientApprovalRequestSchema = z
  .strictObject({
    approvedOn: DateInputSchema,
    lines: z
      .array(z.object({ workOrderItemId: IdInputSchema, clientQuantity: Decimal4StringSchema }))
      .max(5000)
      .default([]),
    note: ReasonSchema.nullable().default(null),
    expectedVersion: ExpectedVersionSchema,
  })
  .superRefine((request, ctx) => {
    if (new Set(request.lines.map((l) => l.workOrderItemId)).size !== request.lines.length) {
      ctx.addIssue({ code: 'custom', path: ['lines'], message: 'An item appears twice' });
    }
  });
export type RecordClientApprovalRequest = z.infer<typeof RecordClientApprovalRequestSchema>;

/**
 * `details.reason` of 409 CONFLICT from certificate writes:
 * - VERSION_CHANGED: someone changed the certificate since it was read.
 * - NOT_DRAFT / NOT_ISSUED / FINAL: the action does not fit the status (FINAL = client approved).
 * - NOTHING_TO_INVOICE: the scope holds no accepted quantity that is not invoiced yet.
 * - SITE_NOT_IN_WORK_ORDER / CABINET_NOT_FOUND / ELEMENT_NOT_FOUND: the scope names something the
 *   work order does not have, or an element that is not in a Main drawing (details carry the ids).
 * - OUTSIDE_ZONE_WORK: accepted, not-invoiced work on Secondary elements of the certificate's sites
 *   that are outside every zone (details: the elements); blocks the issue and revisions.
 * - PLANNING_MISSING: a drawing of the certificate has no accepted planning; send again with
 *   `confirmNoPlanning` (details: the drawings).
 * - CUT_NOT_AVAILABLE: more client cut added back than is open for the item, or than the
 *   work-order quantity leaves.
 * - CLIENT_QUANTITY_ABOVE_CERTIFICATE: the client approved more than the certificate holds.
 * - VAT_PERCENT_MISSING: the contract has no VAT % yet (needed to issue).
 * - OVERLAPS_DRAFT: the scope's quantities are held by another open draft of the work order.
 * - CABINET_NOT_FINISHED / ELEMENT_NOT_FINISHED (ADR-097): a picked cabinet or General element is
 *   not finished in the stage it is picked for (details: `picks`, CertificateUnfinishedPick).
 * - NUMBERS_INVALID (ADR-097): two elements of a cabinet hold one number, or the numbers do not run
 *   1, 2, 3… (details: `problems`, CertificateNumberProblem).
 */
export const CERTIFICATE_CONFLICT_REASONS = [
  'VERSION_CHANGED',
  'NOT_DRAFT',
  'NOT_ISSUED',
  'FINAL',
  'NOTHING_TO_INVOICE',
  'SITE_NOT_IN_WORK_ORDER',
  'CABINET_NOT_FOUND',
  'ELEMENT_NOT_FOUND',
  'OUTSIDE_ZONE_WORK',
  'PLANNING_MISSING',
  'CUT_NOT_AVAILABLE',
  'CLIENT_QUANTITY_ABOVE_CERTIFICATE',
  'VAT_PERCENT_MISSING',
  'OVERLAPS_DRAFT',
  'CABINET_NOT_FINISHED',
  'ELEMENT_NOT_FINISHED',
  'NUMBERS_INVALID',
] as const;
export type CertificateConflictReason = (typeof CERTIFICATE_CONFLICT_REASONS)[number];

// ---------- money ----------

export interface CertificateTotalsInput {
  readonly lines: readonly { readonly workType: WorkType; readonly lineTotal: string }[];
  /** The contract's علاوة %, or null (none). */
  readonly allowancePercent: string | null;
  /** The contract's VAT %, or null before it is entered (drafts only). */
  readonly vatPercent: string | null;
}

export const CertificateSectionTotalSchema = z.object({
  workType: WorkTypeSchema,
  total: DecimalStringSchema,
});

export const CertificateTotalsSchema = z.object({
  /** One per work type present, in the order civil, installation, planning. */
  sections: z.array(CertificateSectionTotalSchema),
  worksTotal: DecimalStringSchema,
  allowancePercent: DecimalStringSchema.nullable(),
  allowance: DecimalStringSchema.nullable(),
  /** works + علاوة (= works when there is none): the amount written in words, before any tax. */
  totalBeforeVat: DecimalStringSchema,
  vatPercent: DecimalStringSchema.nullable(),
  vat: DecimalStringSchema.nullable(),
  grandTotal: DecimalStringSchema,
});
export type CertificateTotals = z.infer<typeof CertificateTotalsSchema>;

/** The certificate's totals, exact (no rounding), in the order of the client's invoice. */
export function certificateTotals(input: CertificateTotalsInput): CertificateTotals {
  const sections = WORK_TYPES.flatMap((workType) => {
    const totals = input.lines.filter((l) => l.workType === workType).map((l) => l.lineTotal);
    return totals.length === 0 ? [] : [{ workType, total: addExact(...totals) }];
  });
  const worksTotal = addExact(...sections.map((section) => section.total));
  const allowance =
    input.allowancePercent === null ? null : percentOfExact(worksTotal, input.allowancePercent);
  const totalBeforeVat = allowance === null ? worksTotal : addExact(worksTotal, allowance);
  const vat = input.vatPercent === null ? null : percentOfExact(totalBeforeVat, input.vatPercent);
  return {
    sections,
    worksTotal,
    allowancePercent: input.allowancePercent,
    allowance,
    totalBeforeVat,
    vatPercent: input.vatPercent,
    vat,
    grandTotal: vat === null ? totalBeforeVat : addExact(totalBeforeVat, vat),
  };
}

// ---------- outputs ----------

/** One frozen line: an item of the work order, its quantity in this certificate and its price. */
export const CertificateLineSchema = z.object({
  workOrderItemId: z.uuid(),
  code: z.string(),
  description: z.string(),
  unit: z.string(),
  workType: WorkTypeSchema,
  quantity: DecimalStringSchema,
  /** Part of `quantity` that is a client cut added back. */
  addedBackCut: DecimalStringSchema,
  unitPrice: DecimalStringSchema,
  /** quantity × unitPrice, exact. */
  lineTotal: DecimalStringSchema,
  /** Set once the client approval is recorded. */
  clientQuantity: DecimalStringSchema.nullable(),
  /** quantity − clientQuantity once approved («مخصوم من العميل»), else null. */
  clientCut: DecimalStringSchema.nullable(),
});
export type CertificateLine = z.infer<typeof CertificateLineSchema>;

export const CertificateVersionEntrySchema = z.object({
  version: z.number().int().min(1),
  /** null for the draft versions and the issue itself. */
  reason: z.string().nullable(),
  byName: z.string(),
  at: z.iso.datetime({ offset: true }),
});
export type CertificateVersionEntry = z.infer<typeof CertificateVersionEntrySchema>;

// ---------- finished or not (ADR-097) ----------

/** One thing left before a stage is finished; the screen names it as the As-Built drawing does. */
export const CertificateHoldingSchema = z.object({
  featureId: z.uuid(),
  featureType: z.string(),
  featureCode: z.string().nullable(),
  /** null = its work, or a change of it, waits for review. */
  step: z.enum(STAGE_STEPS).nullable(),
  /** Metres, connectors or caps left, when they can be counted. */
  left: z.string().nullable(),
});
export type CertificateHolding = z.infer<typeof CertificateHoldingSchema>;

export const CertificateStageReadinessSchema = z.object({
  /** Nothing is left and all of it is accepted. */
  ready: z.boolean(),
  /**
   * The first CERTIFICATE_HOLDING_SHOWN. Not ready with nothing holding it (`holdingCount` 0): no
   * published drawing of the site has it any more, so nothing can say that it is finished.
   */
  holding: z.array(CertificateHoldingSchema),
  holdingCount: z.number().int().min(0),
});
export type CertificateStageReadiness = z.infer<typeof CertificateStageReadinessSchema>;

/** A pick of the scope that may not enter a certificate yet. */
export const CertificateUnfinishedPickSchema = CertificateStageReadinessSchema.omit({
  ready: true,
}).extend({
  stage: ElementStageSchema,
  siteId: z.uuid(),
  /** A Secondary cabinet, or … */
  cabinetName: z.string().nullable(),
  /** … a General element. */
  featureId: z.uuid().nullable(),
});
export type CertificateUnfinishedPick = z.infer<typeof CertificateUnfinishedPickSchema>;

// ---------- the numbers of boxes and رينج (ADR-097) ----------

export const CERTIFICATE_NUMBER_KINDS = ['box', 'ring'] as const;
export const CertificateNumberKindSchema = z.enum(CERTIFICATE_NUMBER_KINDS);
export type CertificateNumberKind = z.infer<typeof CertificateNumberKindSchema>;

/** One box or رينج of a cabinet of the certificate. */
export const CertificateNumberRowSchema = z.object({
  featureId: z.uuid(),
  siteId: z.uuid(),
  cabinetName: z.string(),
  kind: CertificateNumberKindSchema,
  /** As the design writes it; null = an element of the As-Built only. */
  planCode: z.string().nullable(),
  number: z.number().int().min(1),
  /** The number as written on the drawing and the sheets: «1-4/3», «R2». */
  code: z.string(),
  /** What the system proposes (without the edits of the draft). */
  proposed: z.number().int().min(1),
});
export type CertificateNumberRow = z.infer<typeof CertificateNumberRowSchema>;

export const CERTIFICATE_NUMBER_PROBLEMS = ['DUPLICATE', 'OUT_OF_SEQUENCE'] as const;
export const CertificateNumberProblemSchema = z.object({
  featureId: z.uuid(),
  problem: z.enum(CERTIFICATE_NUMBER_PROBLEMS),
});
export type CertificateNumberProblem = z.infer<typeof CertificateNumberProblemSchema>;

/** GET …/certificates/:certificateId/numbers — live on a draft, frozen on an issued version. */
export const CertificateNumbersResponseSchema = z.object({
  version: z.number().int().min(1),
  /** By site, cabinet, boxes before رينج, number. */
  rows: z.array(CertificateNumberRowSchema),
  problems: z.array(CertificateNumberProblemSchema),
});
export type CertificateNumbersResponse = z.infer<typeof CertificateNumbersResponseSchema>;

/** What the draft (or a revision) would hit at issue, shown before the PM presses issue. */
export const CertificateChecksSchema = z.object({
  /** Drawings of the certificate with no accepted, not-invoiced planning (warning). */
  planningMissing: z.array(
    z.object({ drawingId: z.uuid(), siteId: z.uuid(), kind: z.enum(['general', 'secondary']) }),
  ),
  /** Secondary elements outside every zone holding accepted, not-invoiced work (error). */
  outsideZone: z.array(
    z.object({
      featureId: z.uuid(),
      featureType: z.string(),
      featureCode: z.string().nullable(),
      siteId: z.uuid(),
      accepted: DecimalStringSchema,
    }),
  ),
  /** ADR-097: picks that are not finished (any) more (error). */
  unfinished: z.array(CertificateUnfinishedPickSchema).default([]),
  /** ADR-097: numbers to put right before the issue (error). */
  numbers: z.array(CertificateNumberProblemSchema).default([]),
});
export type CertificateChecks = z.infer<typeof CertificateChecksSchema>;

export const CertificateSchema = z.object({
  id: z.uuid(),
  contractId: z.uuid(),
  projectId: z.uuid(),
  /** Next number of the contract, given at issue; null on a draft. */
  number: z.number().int().min(1).nullable(),
  status: CertificateStatusSchema,
  version: z.number().int().min(1),
  issueDate: z.iso.date().nullable(),
  scope: CertificateScopeSchema,
  currency: CurrencyCodeSchema,
  lines: z.array(CertificateLineSchema),
  totals: CertificateTotalsSchema,
  history: z.array(CertificateVersionEntrySchema),
  /** Live checks of a draft; on an issued certificate the checks of a revision of the same scope. */
  checks: CertificateChecksSchema,
  createdAt: z.iso.datetime({ offset: true }),
  issuedAt: z.iso.datetime({ offset: true }).nullable(),
  clientApprovedOn: z.iso.date().nullable(),
});
export type Certificate = z.infer<typeof CertificateSchema>;

export const CertificateSummarySchema = CertificateSchema.pick({
  id: true,
  number: true,
  status: true,
  version: true,
  issueDate: true,
  currency: true,
  createdAt: true,
  clientApprovedOn: true,
}).extend({ grandTotal: DecimalStringSchema, lineCount: z.number().int().min(0) });
export type CertificateSummary = z.infer<typeof CertificateSummarySchema>;

export const CertificateListResponseSchema = z.object({ items: z.array(CertificateSummarySchema) });
export type CertificateListResponse = z.infer<typeof CertificateListResponseSchema>;

// ---------- what can be picked ----------

/**
 * GET /projects/:projectId/certificates/options — what the PM can pick for a new certificate: the
 * work order's sites, the Secondary cabinets of each site and the elements of each General
 * drawing, each with its accepted quantity not yet invoiced (all items together, display only).
 */
export const CertificateOptionCabinetSchema = z.object({
  siteId: z.uuid(),
  cabinetName: z.string(),
  civilOpen: z.boolean(),
  installationOpen: z.boolean(),
  /** ADR-097: a cabinet is picked for a stage only when it is ready. Absent = nothing to invoice. */
  civil: CertificateStageReadinessSchema.optional(),
  installation: CertificateStageReadinessSchema.optional(),
});
export type CertificateOptionCabinet = z.infer<typeof CertificateOptionCabinetSchema>;

export const CertificateOptionElementSchema = z.object({
  siteId: z.uuid(),
  featureId: z.uuid(),
  featureType: z.string(),
  /** Its code or name in the drawing; null when it has none. */
  featureCode: z.string().nullable(),
  /** ADR-091: a route's design length (m) and the codes at its ends, which name it. */
  lengthM: DecimalStringSchema.nullable().optional(),
  routeEnds: RouteEndsSchema.optional(),
  civilOpen: z.boolean(),
  installationOpen: z.boolean(),
  /** ADR-097: as on a cabinet. */
  civil: CertificateStageReadinessSchema.optional(),
  installation: CertificateStageReadinessSchema.optional(),
});
export type CertificateOptionElement = z.infer<typeof CertificateOptionElementSchema>;

export const CertificateOptionCutSchema = z.object({
  workOrderItemId: z.uuid(),
  code: z.string(),
  description: z.string(),
  unit: z.string(),
  /** Cut by the client and not added back yet («مخصوم من العميل»). */
  open: DecimalStringSchema,
});
export type CertificateOptionCut = z.infer<typeof CertificateOptionCutSchema>;

export const CertificateOptionsResponseSchema = z.object({
  sites: z.array(z.object({ id: z.uuid(), name: z.string() })),
  cabinets: z.array(CertificateOptionCabinetSchema),
  mainElements: z.array(CertificateOptionElementSchema),
  clientCuts: z.array(CertificateOptionCutSchema),
  /** The contract's VAT %; null until the admin enters it (needed to issue). */
  vatPercent: DecimalStringSchema.nullable(),
});
export type CertificateOptionsResponse = z.infer<typeof CertificateOptionsResponseSchema>;
