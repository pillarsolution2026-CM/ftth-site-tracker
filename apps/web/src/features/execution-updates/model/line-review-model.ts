import { z } from 'zod';
import type { MessageKey } from '@ftth/i18n';
import {
  CorrectReturnedLineRequestSchema,
  draftsOfOdfPorts,
  LineDimensionsSchema,
  needsBoxMaterial,
  readOdfPortDrafts,
  volumeOf,
  type LinePart,
  type OdfPortDraft,
  type CorrectReturnedLineRequest,
  type LineDecisionInput,
  type LineReviewConflictReason,
  type LineReviewDecision,
  type LineReviewState,
  type LineReviewStatus,
  type UpdateListItem,
  type UpdateListLine,
} from '@ftth/shared';
import type { ClientErrorCode } from '@/shared/api/bff-client';
import { normalizeDecimalInput } from '@/shared/lib/decimal';
import {
  buildMaterials,
  draftsOfMaterials,
  failureOfProblem,
  isLineMaterialProblem,
  lineProblemOf,
  lineQuantityOf,
  type MaterialDraft,
  type MaterialFailure,
  type Message,
} from '@/features/installed-materials/model/installed-materials-model';

/** A line is addressed by its update and its number inside it. */
export function lineKey(updateId: string, lineNo: number): string {
  return `${updateId}:${lineNo}`;
}

/** A line without a review row (older data) is pending, never decided. */
export function lineStatusOf(line: UpdateListLine): LineReviewStatus {
  return line.review?.status ?? 'pending';
}

export const LINE_STATUS_LABEL: Record<LineReviewStatus, MessageKey> = {
  pending: 'updatesList.review.status.pending',
  approved: 'updatesList.review.status.approved',
  rejected: 'updatesList.review.status.rejected',
  returned: 'updatesList.review.status.returned',
};

/** Status is a mark and a word, never colour alone. */
export const LINE_STATUS_ICON: Record<LineReviewStatus, string> = {
  pending: '…',
  approved: '✓',
  rejected: '✕',
  returned: '↩',
};

export const DECISION_LABEL: Record<LineReviewDecision, MessageKey> = {
  approve: 'updatesList.review.decision.approve',
  reject: 'updatesList.review.decision.reject',
  return: 'updatesList.review.decision.return',
};

/** True once the line is in a client certificate: its decision is locked. */
export function isLocked(line: UpdateListLine): boolean {
  return line.review?.inCertificate ?? false;
}

/** A line the reviewer can act on: capability from the server and not in a certificate. */
export function isReviewable(line: UpdateListLine): boolean {
  return line.canReview && !isLocked(line);
}

/** Bulk approval only picks lines still waiting for a decision (no reason is needed for them). */
export function isSelectable(line: UpdateListLine): boolean {
  return isReviewable(line) && lineStatusOf(line) === 'pending';
}

/** Reject and return need a reason; so does changing a decision in force, also to approve. */
export function reasonNeeded(
  decision: LineReviewDecision,
  review: LineReviewState | null,
): boolean {
  if (decision !== 'approve') return true;
  return review !== null && review.status !== 'pending';
}

function decisionInForce(review: LineReviewState | null): LineReviewDecision | null {
  if (review === null) return null;
  if (review.status === 'approved') return 'approve';
  if (review.status === 'rejected') return 'reject';
  if (review.status === 'returned') return 'return';
  return null;
}

/** The decisions still open to the reviewer (the same one again is refused: SAME_DECISION). */
export function availableDecisions(line: UpdateListLine): LineReviewDecision[] {
  const current = decisionInForce(line.review);
  return (['approve', 'reject', 'return'] as const).filter((d) => d !== current);
}

export function decisionInput(
  updateId: string,
  line: UpdateListLine,
  decision: LineReviewDecision,
  reason: string | null,
): LineDecisionInput {
  return {
    updateId,
    lineNo: line.lineNo,
    decision,
    reason: reason === null || reason.trim() === '' ? null : reason.trim(),
    expectedDecisionCount: line.review?.decisionCount ?? 0,
    expectedCorrectionCount: line.review?.correctionCount ?? 0,
  };
}

/** The inputs of the selected lines, in list order, for one bulk approval. */
export function approvalsOf(
  items: readonly UpdateListItem[],
  selected: ReadonlySet<string>,
): LineDecisionInput[] {
  return items.flatMap((update) =>
    update.lines
      .filter((line) => isSelectable(line) && selected.has(lineKey(update.id, line.lineNo)))
      .map((line) => decisionInput(update.id, line, 'approve', null)),
  );
}

// ---------- errors ----------

export type ReviewError =
  | { kind: 'reason'; reason: LineReviewConflictReason; details?: unknown }
  | { kind: 'code'; code: ClientErrorCode }
  | { kind: 'reasonMissing' };

export const CONFLICT_MESSAGE: Record<LineReviewConflictReason, MessageKey> = {
  DECISION_CHANGED: 'updatesList.review.conflict.DECISION_CHANGED',
  REASON_REQUIRED: 'updatesList.review.conflict.REASON_REQUIRED',
  SAME_DECISION: 'updatesList.review.conflict.SAME_DECISION',
  LINE_IN_CERTIFICATE: 'updatesList.review.conflict.LINE_IN_CERTIFICATE',
  ABOVE_WORK_ORDER: 'updatesList.review.conflict.ABOVE_WORK_ORDER',
  LINE_NOT_RETURNED: 'updatesList.review.conflict.LINE_NOT_RETURNED',
  NOT_OWN_LINE: 'updatesList.review.conflict.NOT_OWN_LINE',
  QUANTITY_NOT_VOLUME: 'updatesList.review.conflict.QUANTITY_NOT_VOLUME',
  // ADR-069: a rejected line that counts again is checked again.
  CONTRACTOR_QUANTITY_EXCEEDED: 'updatesList.review.conflict.CONTRACTOR_QUANTITY_EXCEEDED',
  CABINET_RECORDED_IN_OTHER_DRAWING:
    'updatesList.review.conflict.CABINET_RECORDED_IN_OTHER_DRAWING',
  // ADR-066: the materials of the line; the text takes the numbers of the details.
  MATERIAL_NOT_OFFERED: 'installedMaterials.conflict.MATERIAL_NOT_OFFERED',
  MATERIAL_DETAIL_INVALID: 'installedMaterials.conflict.MATERIAL_DETAIL_INVALID',
  DRUM_MISMATCH: 'installedMaterials.conflict.DRUM_MISMATCH',
  CABLE_MISMATCH: 'installedMaterials.conflict.CABLE_MISMATCH',
  PATCH_CORDS_BELOW_MIN: 'installedMaterials.conflict.PATCH_CORDS_BELOW_MIN',
  // ADR-084: a line that installs the box keeps its box material.
  BOX_MATERIAL_REQUIRED: 'installedMaterials.conflict.BOX_MATERIAL_REQUIRED',
  ODF_PORTS_TAKEN: 'updatesList.review.conflict.ODF_PORTS_TAKEN',
  ODF_PORTS_NOT_ALLOWED: 'updatesList.review.conflict.ODF_PORTS_NOT_ALLOWED',
  // ADR-097
  PART_INVALID: 'updatesList.review.conflict.PART_INVALID',
  ELEMENT_NOT_ACCEPTED: 'updatesList.review.conflict.ELEMENT_NOT_ACCEPTED',
};

/** ADR-085: the box already holding the port, as the server names it. */
const PortTakenDetailsSchema = z.object({
  box: z.string(),
  odf: z.string(),
  cassette: z.string(),
  port: z.string(),
});

const CONFLICT_REASONS = new Set<string>(Object.keys(CONFLICT_MESSAGE));

export function isConflictReason(value: string | null): value is LineReviewConflictReason {
  return value !== null && CONFLICT_REASONS.has(value);
}

/** The message of a refused request, with the numbers of a materials problem filled in. */
export function reviewMessage(error: ReviewError): Message {
  if (error.kind === 'reasonMissing') return { key: 'updatesList.review.reasonRequired' };
  if (error.kind === 'reason') {
    if (isLineMaterialProblem(error.reason)) {
      return failureOfProblem(error.reason, error.details).message;
    }
    const taken = PortTakenDetailsSchema.safeParse(error.details);
    if (error.reason === 'ODF_PORTS_TAKEN' && taken.success) {
      return { key: CONFLICT_MESSAGE.ODF_PORTS_TAKEN, params: taken.data };
    }
    return { key: CONFLICT_MESSAGE[error.reason] };
  }
  return { key: `errors.${error.code}` };
}

/** The line a materials refusal of an approval belongs to: the one the server names, else null. */
export function materialTargetOf(error: ReviewError): MaterialFailure['target'] {
  return error.kind === 'reason' && isLineMaterialProblem(error.reason)
    ? failureOfProblem(error.reason, error.details).target
    : null;
}

/** ABOVE_WORK_ORDER details: the items whose accepted quantity passes the work order's. */
const AboveWorkOrderDetailsSchema = z.object({
  items: z.array(
    z.object({
      workOrderItemId: z.string(),
      code: z.string(),
      workOrderQuantity: z.string(),
      acceptedQuantity: z.string(),
    }),
  ),
});
export type AboveWorkOrderItem = z.infer<typeof AboveWorkOrderDetailsSchema>['items'][number];

export function aboveWorkOrderItems(details: unknown): AboveWorkOrderItem[] {
  const parsed = AboveWorkOrderDetailsSchema.safeParse(details);
  return parsed.success ? parsed.data.items : [];
}

// ---------- supervisor correction ----------

export interface CorrectionForm {
  quantity: string;
  lengthM: string;
  widthM: string;
  depthM: string;
  note: string;
  /** ADR-066: the line's materials as typed, edited with the quantity in one save. */
  materials: MaterialDraft[];
  /** ADR-085: the box's ports in the cabinet as typed (a line that records them). */
  odfPorts: OdfPortDraft[];
  /** ADR-097: the executed part as it should be; null keeps the one in force. */
  part: LinePart | null;
}

export function correctionFormOf(line: UpdateListLine): CorrectionForm {
  const dims = line.dimensions;
  return {
    quantity: line.review?.quantity ?? line.quantity,
    lengthM: dims?.lengthM ?? '',
    widthM: dims?.widthM ?? '',
    depthM: dims?.depthM ?? '',
    note: '',
    materials: draftsOfMaterials(line.materials),
    odfPorts: draftsOfOdfPorts(line.odfPorts),
    part: null,
  };
}

/** A dimensioned line (m3) re-sends its dimensions; its quantity is always L × W × D. */
export function isDimensioned(line: UpdateListLine): boolean {
  return line.dimensions !== null;
}

/** L × W × D of the form, or null while a dimension is missing or invalid. */
export function formVolume(form: CorrectionForm): string | null {
  const dims = LineDimensionsSchema.safeParse({
    lengthM: normalizeDecimalInput(form.lengthM),
    widthM: normalizeDecimalInput(form.widthM),
    depthM: normalizeDecimalInput(form.depthM),
  });
  return dims.success ? volumeOf(dims.data) : null;
}

/** The quantity the form stands for now (the volume of a dimensioned line), or null while invalid. */
export function formQuantity(line: UpdateListLine, form: CorrectionForm): string | null {
  return isDimensioned(line) ? formVolume(form) : lineQuantityOf(form.quantity);
}

/** Materials travel with the correction when the line has some or the contract offers some. */
export const takesMaterials = (line: UpdateListLine): boolean =>
  line.materials.length > 0 || line.offeredMaterials.length > 0;

/**
 * ADR-084: the returned line installs a box (a BOX line on a box, given whole or its part
 * «تركيب البوكس») and a box material may be added, so the correction keeps one.
 */
export const correctionNeedsBox = (
  line: Pick<UpdateListLine, 'mainGroup' | 'performer' | 'offeredMaterials'>,
  featureType: string | null,
): boolean =>
  needsBoxMaterial(
    { featureType, main: line.mainGroup, scope: line.performer?.scope ?? null },
    line.offeredMaterials,
  );

export type CorrectionResult =
  | { ok: true; request: CorrectReturnedLineRequest }
  | { ok: false; error: Message; material: MaterialFailure | null };

export function buildCorrection(
  line: UpdateListLine,
  form: CorrectionForm,
  element: { hasCabinet: boolean; featureType: string | null },
  expectedDecisionCount: number,
): CorrectionResult {
  const { hasCabinet } = element;
  const fail = (key: MessageKey): CorrectionResult => ({
    ok: false,
    error: { key },
    material: null,
  });
  let dimensions: unknown = null;
  let quantity = normalizeDecimalInput(form.quantity);
  if (isDimensioned(line)) {
    const volume = formVolume(form);
    if (volume === null) return fail('updatesList.review.correct.invalidDimensions');
    dimensions = {
      lengthM: normalizeDecimalInput(form.lengthM),
      widthM: normalizeDecimalInput(form.widthM),
      depthM: normalizeDecimalInput(form.depthM),
    };
    quantity = volume;
  }
  let materials: unknown = null;
  if (takesMaterials(line)) {
    const built = buildMaterials(form.materials, hasCabinet);
    if (!built.ok) return fail('updatesList.review.correct.invalidMaterials');
    materials = built.materials;
  }
  // ADR-085: a line that records the box's ports sends them as they should be (none = cleared).
  let odfPorts: unknown = null;
  if (line.recordsOdfPorts) {
    const read = readOdfPortDrafts(form.odfPorts);
    if ('problem' in read) return fail('field.correct.problems.ODF_PORTS');
    odfPorts = read.ranges;
  }
  const parsed = CorrectReturnedLineRequestSchema.safeParse({
    quantity,
    dimensions,
    note: form.note.trim() === '' ? null : form.note.trim(),
    materials,
    odfPorts,
    part: form.part,
    expectedDecisionCount,
  });
  if (!parsed.success) return fail('updatesList.review.correct.invalidQuantity');
  if (takesMaterials(line)) {
    // The same check as the server: refused here until corrected, with the numbers.
    const problem = lineProblemOf(
      {
        main: line.mainGroup,
        quantity: parsed.data.quantity,
        needsBox: correctionNeedsBox(line, element.featureType),
      },
      form.materials,
      hasCabinet,
    );
    if (problem) return { ok: false, error: problem.message, material: problem };
  }
  return { ok: true, request: parsed.data };
}
