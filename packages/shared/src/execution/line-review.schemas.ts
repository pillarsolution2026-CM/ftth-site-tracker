import { z } from 'zod';
import { Decimal4StringSchema, DecimalStringSchema } from '../common/decimal.js';
import { freeText } from '../common/safe-input.js';
import {
  CorrectedMaterialsSchema,
  LINE_MATERIAL_PROBLEMS,
} from '../materials/installed-materials.js';
import { ODF_PORT_PROBLEMS, OdfPortsSchema } from '../materials/odf-ports.js';
import { LineDimensionsSchema } from './element-groups.js';
import { LinePartSchema } from './line-part.schemas.js';
import type { UpdateStatus } from './execution.schemas.js';

/**
 * QC review of the work recorded on the phones, PER LINE (ADR-063, owner 2026-11-28).
 *
 * - QC, the PM or the admin decides (permission `execution:review`), one level; a PM / admin may
 *   decide on work he recorded himself.
 * - Each line of an update gets its own decision: approve; reject with a reason (the line goes
 *   back to the supervisor and its quantity no longer counts); or return it for a quantity
 *   correction (the line stays pending until the supervisor records the right quantity — on the
 *   web, «الشغل المسجّل», his sites only).
 * - A decision may be changed, with a reason, until the line is in a client certificate; every
 *   decision and every correction is kept (append-only).
 * - Approving above the work-order quantity is a warning, not a block: the reviewer confirms it.
 */

/** technical: lines decided in one request (bulk approval). */
export const REVIEW_MAX_LINES_PER_REQUEST = 500;
/** Longest reason / note. Same as the update note. */
export const REVIEW_REASON_MAX_LENGTH = 2000;

/** The state of one update line. `returned` = sent back for a quantity correction. */
export const LINE_REVIEW_STATUSES = ['pending', 'approved', 'rejected', 'returned'] as const;
export const LineReviewStatusSchema = z.enum(LINE_REVIEW_STATUSES);
export type LineReviewStatus = z.infer<typeof LineReviewStatusSchema>;

export const LINE_REVIEW_DECISIONS = ['approve', 'reject', 'return'] as const;
export const LineReviewDecisionSchema = z.enum(LINE_REVIEW_DECISIONS);
export type LineReviewDecision = z.infer<typeof LineReviewDecisionSchema>;

/** The line status a decision leaves. */
export function statusAfterDecision(decision: LineReviewDecision): LineReviewStatus {
  if (decision === 'approve') return 'approved';
  return decision === 'reject' ? 'rejected' : 'returned';
}

/**
 * The status of a whole update for the phone and older screens, from its lines: any line still
 * pending or returned → pending; every line rejected → rejected; otherwise (at least one approved,
 * the rest rejected) → approved.
 */
export function updateStatusOf(lines: readonly LineReviewStatus[]): UpdateStatus {
  if (lines.length === 0) return 'pending';
  if (lines.some((status) => status === 'pending' || status === 'returned')) return 'pending';
  return lines.every((status) => status === 'rejected') ? 'rejected' : 'approved';
}

const LINE_STATE_ORDER: readonly LineReviewStatus[] = [
  'pending',
  'returned',
  'approved',
  'rejected',
];

/**
 * User test item 42: how many lines of an update are in each review state, in a fixed order
 * (states with no line left out), so a screen says «معتمد (1) · مُرجَع (1)» instead of the whole
 * update's «بانتظار المراجعة» over lines already decided.
 */
export function lineStateCounts(
  statuses: readonly LineReviewStatus[],
): { status: LineReviewStatus; count: number }[] {
  return LINE_STATE_ORDER.flatMap((status) => {
    const count = statuses.filter((candidate) => candidate === status).length;
    return count === 0 ? [] : [{ status, count }];
  });
}

const ReasonSchema = freeText(REVIEW_REASON_MAX_LENGTH);

/** A line of an update: the update and the line number inside it (1..n). */
export const UpdateLineRefSchema = z.object({
  updateId: z.uuid(),
  lineNo: z.number().int().min(1),
});
export type UpdateLineRef = z.infer<typeof UpdateLineRefSchema>;

export const LineDecisionInputSchema = UpdateLineRefSchema.extend({
  decision: LineReviewDecisionSchema,
  /** Required to reject or return, and to change an earlier decision (server: REASON_REQUIRED). */
  reason: ReasonSchema.nullable().default(null),
  /**
   * Optimistic concurrency: the number of decisions already on the line (0 = never decided). If
   * someone decided or the supervisor corrected in between, the server answers DECISION_CHANGED.
   */
  expectedDecisionCount: z.number().int().min(0),
  /** The line's correction count the reviewer saw (0 = never corrected). */
  expectedCorrectionCount: z.number().int().min(0),
}).superRefine((input, ctx) => {
  if (input.decision !== 'approve' && input.reason === null) {
    ctx.addIssue({
      code: 'custom',
      path: ['reason'],
      message: 'A rejection or return needs a reason',
    });
  }
});
export type LineDecisionInput = z.infer<typeof LineDecisionInputSchema>;

/**
 * POST /projects/:projectId/execution-review/decisions — one or many lines (bulk approval), all
 * or nothing. `confirmAboveWorkOrder` is the reviewer's answer to the ABOVE_WORK_ORDER warning.
 */
export const ReviewLinesRequestSchema = z
  .strictObject({
    decisions: z.array(LineDecisionInputSchema).min(1).max(REVIEW_MAX_LINES_PER_REQUEST),
    confirmAboveWorkOrder: z.boolean().default(false),
  })
  .superRefine((request, ctx) => {
    const keys = new Set(request.decisions.map((d) => `${d.updateId}:${d.lineNo}`));
    if (keys.size !== request.decisions.length) {
      ctx.addIssue({ code: 'custom', path: ['decisions'], message: 'A line appears twice' });
    }
  });
export type ReviewLinesRequest = z.infer<typeof ReviewLinesRequestSchema>;

/**
 * PUT /projects/:projectId/execution-updates/:updateId/lines/:lineNo/correction — the supervisor
 * answers a returned line from the web with the right quantity (his own line, his sites only).
 * A digging m3 line sends its dimensions again (quantity = L × W × D, ADR-056). The line goes
 * back to `pending`.
 */
export const CorrectReturnedLineRequestSchema = z.strictObject({
  quantity: Decimal4StringSchema.refine((value) => !/^0(\.0+)?$/.test(value), 'Must be > 0'),
  dimensions: LineDimensionsSchema.nullable().default(null),
  note: freeText(REVIEW_REASON_MAX_LENGTH).nullable().default(null),
  /** ADR-066: the line's materials as they should be; null keeps them (they are checked again). */
  materials: CorrectedMaterialsSchema.nullable().default(null),
  /**
   * ADR-085: the box's ODF ports as they should be (empty = none); null keeps them (an older
   * phone). Checked again like at recording.
   */
  odfPorts: OdfPortsSchema.nullable().default(null),
  /** ADR-097: the part as it should be; null (or absent, an older phone) keeps it. */
  part: LinePartSchema.nullable().default(null),
  /** The decision count when the line was returned; DECISION_CHANGED if it moved on since. */
  expectedDecisionCount: z.number().int().min(1),
});
export type CorrectReturnedLineRequest = z.infer<typeof CorrectReturnedLineRequestSchema>;

/**
 * `details.reason` of 409 CONFLICT from review and correction writes:
 * - DECISION_CHANGED: the line was decided or corrected by someone else since it was read.
 * - REASON_REQUIRED: rejecting, returning or changing an earlier decision needs a reason.
 * - SAME_DECISION: the line already has this decision.
 * - LINE_IN_CERTIFICATE: the line is in an issued client or contractor certificate; locked.
 * - ABOVE_WORK_ORDER: approving takes accepted quantity above the work-order quantity; details
 *   carry `items: [{ workOrderItemId, code, workOrderQuantity, acceptedQuantity }]`; resend with
 *   `confirmAboveWorkOrder: true` to go on (a warning, never a block).
 * - LINE_NOT_RETURNED: a correction was sent for a line that is not returned.
 * - NOT_OWN_LINE: only the supervisor who recorded the line corrects it.
 * - LINE_MATERIAL_PROBLEMS (ADR-066): the line's materials, on a correction; DRUM / CABLE also on
 *   approving (details as strings).
 * - CONTRACTOR_QUANTITY_EXCEEDED (ADR-069): a rejected line counts again (approved or returned) and
 *   the contractor would hold less than what is recorded on them.
 * - CABINET_RECORDED_IN_OTHER_DRAWING (ADR-069): a rejected record of a cabinet counts again while
 *   the cabinet is recorded on its other drawing (ADR-058).
 * - QUANTITY_NOT_VOLUME: the quantity of a dimensioned line is not L × W × D.
 * - ODF_PORT_PROBLEMS (ADR-085): the box's ports, on a correction (details as strings).
 * - PART_INVALID (ADR-097): a part on a line that is not a route's works line.
 * - ELEMENT_NOT_ACCEPTED (ADR-097): the line is on a new element whose As-Built edit is not approved
 *   yet; accept the element first.
 */
export const LINE_REVIEW_CONFLICT_REASONS = [
  'DECISION_CHANGED',
  'REASON_REQUIRED',
  'SAME_DECISION',
  'LINE_IN_CERTIFICATE',
  'ABOVE_WORK_ORDER',
  'LINE_NOT_RETURNED',
  'NOT_OWN_LINE',
  'QUANTITY_NOT_VOLUME',
  'CONTRACTOR_QUANTITY_EXCEEDED',
  'CABINET_RECORDED_IN_OTHER_DRAWING',
  ...LINE_MATERIAL_PROBLEMS,
  ...ODF_PORT_PROBLEMS,
  'PART_INVALID',
  'ELEMENT_NOT_ACCEPTED',
] as const;
export type LineReviewConflictReason = (typeof LINE_REVIEW_CONFLICT_REASONS)[number];

// ---------- outputs ----------

/** One decision in the line's history (append-only). */
export const LineDecisionEntrySchema = z.object({
  /** 1..n in order. */
  decisionNo: z.number().int().min(1),
  decision: LineReviewDecisionSchema,
  reason: z.string().nullable(),
  decidedByName: z.string(),
  decidedAt: z.iso.datetime({ offset: true }),
});
export type LineDecisionEntry = z.infer<typeof LineDecisionEntrySchema>;

/** One quantity correction by the supervisor (append-only). */
export const LineCorrectionEntrySchema = z.object({
  correctionNo: z.number().int().min(1),
  quantityBefore: DecimalStringSchema,
  quantityAfter: DecimalStringSchema,
  note: z.string().nullable(),
  correctedByName: z.string(),
  correctedAt: z.iso.datetime({ offset: true }),
});
export type LineCorrectionEntry = z.infer<typeof LineCorrectionEntrySchema>;

/** The review state of one line, as the QC inbox and the supervisor's page show it. */
export const LineReviewStateSchema = UpdateLineRefSchema.extend({
  status: LineReviewStatusSchema,
  /** The quantity in force: the recorded one, or the last correction. */
  quantity: DecimalStringSchema,
  /** The quantity first recorded on the phone (never changes). */
  recordedQuantity: DecimalStringSchema,
  decisionCount: z.number().int().min(0),
  correctionCount: z.number().int().min(0),
  /** The reason of the decision in force (reject / return), else null. */
  reason: z.string().nullable(),
  /** True once the line is in a client certificate: decisions are locked. */
  inCertificate: z.boolean(),
  decisions: z.array(LineDecisionEntrySchema),
  corrections: z.array(LineCorrectionEntrySchema),
});
export type LineReviewState = z.infer<typeof LineReviewStateSchema>;

export const ReviewLinesResponseSchema = z.object({ lines: z.array(LineReviewStateSchema) });
export type ReviewLinesResponse = z.infer<typeof ReviewLinesResponseSchema>;

/**
 * ADR-092 (user test item 12): what a reviewer is told about a line the supervisor corrected —
 * the last correction (quantity before → after, his note, his name) and the reason of the return
 * it answered. Null on a line never corrected.
 */
export interface CorrectionSign {
  quantityBefore: string;
  quantityAfter: string;
  note: string | null;
  correctedByName: string;
  returnReason: string | null;
}

export function correctionSignOf(review: LineReviewState | null): CorrectionSign | null {
  if (!review) return null;
  const last = review.corrections[review.corrections.length - 1];
  if (!last) return null;
  const correctedAt = Date.parse(last.correctedAt);
  const returns = review.decisions.filter(
    (entry) => entry.decision === 'return' && Date.parse(entry.decidedAt) <= correctedAt,
  );
  const answered = returns[returns.length - 1];
  return {
    quantityBefore: last.quantityBefore,
    quantityAfter: last.quantityAfter,
    note: last.note,
    correctedByName: last.correctedByName,
    returnReason: answered?.reason ?? null,
  };
}
