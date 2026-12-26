import {
  EVENT_ENTITIES,
  EVENT_TYPES,
  recordsOdfPorts,
  sameQuantity,
  takesPart,
  volumeOf,
  type CorrectReturnedLineRequest,
  type FeatureType,
  type LineDecisionInput,
  type LineReviewConflictReason,
  type LineReviewState,
  type ReviewLinesRequest,
  type ReviewLinesResponse,
} from '@ftth/shared';
import { AppError } from '../../../common/app-error.js';
import type { Clock, IdGenerator } from '../../../common/clock.js';
import {
  approvalProblem,
  prepareCorrection,
  storeCorrection,
} from '../../materials/application/line-materials.js';
import { takenPortsRefusal } from '../../materials/application/odf-ports.js';
import { itemsAboveWorkOrder, refuseDecision } from '../domain/line-review.js';
import type { LineFacts, LineReviewTx, LineReviewUnitOfWork } from './line-review.ports.js';
import type { ExecutionScope } from './ports.js';

const MESSAGES: Record<LineReviewConflictReason, string> = {
  DECISION_CHANGED: 'The line was decided or corrected since you read it; reload it',
  REASON_REQUIRED: 'A reason is required',
  SAME_DECISION: 'The line already has this decision',
  LINE_IN_CERTIFICATE: 'The line is in a certificate; its decision is locked',
  ABOVE_WORK_ORDER: 'Approving takes the accepted quantity above the work-order quantity',
  LINE_NOT_RETURNED: 'Only a returned line can be corrected',
  NOT_OWN_LINE: 'Only the supervisor who recorded the line can correct it',
  QUANTITY_NOT_VOLUME: 'The quantity must equal length × width × depth',
  CONTRACTOR_QUANTITY_EXCEEDED: 'The contractor quantity would be exceeded',
  CABINET_RECORDED_IN_OTHER_DRAWING: 'The cabinet is recorded on its other drawing',
  MATERIAL_NOT_OFFERED: 'A material is not offered under the line',
  MATERIAL_DETAIL_INVALID: 'A detail is missing or does not belong to the material',
  DRUM_MISMATCH: 'The drum difference is not the quantity of the material',
  CABLE_MISMATCH: 'The blown cable is not equal to the blowing line',
  PATCH_CORDS_BELOW_MIN: 'The patch cords are below the minimum of the cabinet',
  BOX_MATERIAL_REQUIRED: 'A line that installs the box needs its box material',
  ODF_PORTS_NOT_ALLOWED: 'This line does not record the ODF ports of a box',
  ODF_PORTS_TAKEN: 'Another box of the cabinet holds one of these ODF ports',
  PART_INVALID: 'Only a works line of a route says which part was done',
  ELEMENT_NOT_ACCEPTED: 'The element itself is not accepted in the As-Built',
};

function conflict(
  reason: LineReviewConflictReason,
  details: Record<string, unknown> = {},
): AppError {
  return new AppError('CONFLICT', MESSAGES[reason], { reason, ...details });
}

const refOf = (line: LineFacts) => ({ updateId: line.updateId, lineNo: line.lineNo });

/**
 * ADR-063: QC / PM / admin decide on lines, one or many, all or nothing. Every decision is a new
 * row; the line's status and the update's status are derived from the rows.
 */
export class ReviewLinesUseCase {
  constructor(
    private readonly uow: LineReviewUnitOfWork,
    private readonly clock: Clock,
  ) {}

  async execute(input: {
    projectId: string;
    reviewerId: string;
    scope: ExecutionScope;
    request: ReviewLinesRequest;
  }): Promise<ReviewLinesResponse> {
    const { projectId } = input;
    const request = canonicalRequest(input.request);
    return this.uow.run(async (tx) => {
      await tx.lockProject(projectId);
      const refs = request.decisions.map((d) => ({ updateId: d.updateId, lineNo: d.lineNo }));
      const facts = await tx.lockLines(projectId, refs, input.scope);
      const byKey = new Map(facts.map((line) => [`${line.updateId}:${line.lineNo}`, line]));
      const pairs = request.decisions.map((decision) => {
        const line = byKey.get(`${decision.updateId}:${decision.lineNo}`);
        if (!line) throw new AppError('NOT_FOUND', 'Update line not found');
        return { decision, line };
      });
      const locked = await tx.linesInCertificate(projectId, refs);
      for (const { decision, line } of pairs) {
        const refusal = refuseDecision(
          line,
          decision,
          locked.has(`${line.updateId}:${line.lineNo}`),
        );
        if (refusal) {
          throw conflict(refusal, { updateId: line.updateId, lineNo: line.lineNo });
        }
      }

      await refuseWithoutElement(tx, projectId, pairs);
      const mismatch = await approvalProblem(
        tx.materials,
        projectId,
        pairs.filter((p) => p.decision.decision === 'approve').map((p) => p.line),
      );
      if (mismatch) {
        const { updateId, lineNo, refusal } = mismatch;
        throw conflict(refusal.problem, { ...refusal.details, updateId, lineNo });
      }

      // The reviewer's confirmation of the ABOVE_WORK_ORDER warning (never a block).
      if (!request.confirmAboveWorkOrder) {
        const itemIds = [
          ...new Set(
            pairs
              .filter((p) => p.decision.decision === 'approve')
              .map((p) => p.line.workOrderItemId),
          ),
        ];
        if (itemIds.length > 0) {
          const above = itemsAboveWorkOrder(
            await tx.acceptanceOf(projectId, itemIds),
            pairs.map((p) => ({ line: p.line, decision: p.decision.decision })),
          );
          if (above.length > 0) throw conflict('ABOVE_WORK_ORDER', { items: above });
        }
      }

      const at = this.clock.now();
      for (const { decision, line } of pairs) {
        await tx.insertDecision({
          projectId,
          line,
          input: decision,
          deciderId: input.reviewerId,
          at,
        });
        await tx.appendEvent({
          projectId,
          entity: EVENT_ENTITIES.executionUpdateLine,
          entityId: `${line.updateId}:${line.lineNo}`,
          type: EVENT_TYPES.executionLineDecided,
          actorId: input.reviewerId,
          payload: {
            updateId: line.updateId,
            lineNo: line.lineNo,
            decisionNo: line.decisionCount + 1,
            decision: decision.decision,
            reason: decision.reason,
            previousStatus: line.status,
            quantity: line.quantity,
            confirmedAboveWorkOrder: request.confirmAboveWorkOrder,
          },
        });
      }
      for (const updateId of new Set(pairs.map((p) => p.line.updateId))) {
        await tx.refreshUpdateStatus(projectId, updateId, at);
      }
      await refuseRevived(tx, projectId, pairs);
      return { lines: await tx.readStates(projectId, refs) };
    });
  }
}

/**
 * ADR-097: work counts on an element that is part of the As-Built. A line of a new element is
 * approved after the element; on one that was rejected or cancelled nothing is taken back.
 */
async function refuseWithoutElement(
  tx: LineReviewTx,
  projectId: string,
  pairs: readonly { decision: LineDecisionInput; line: LineFacts }[],
): Promise<void> {
  const counting = pairs.filter((p) => p.decision.decision !== 'reject');
  const ids = [...new Set(counting.flatMap((p) => p.line.update.featureId ?? []))];
  if (ids.length === 0) return;
  const standing = await tx.elementsNotStanding(projectId, ids);
  for (const { decision, line } of counting) {
    const problem = line.update.featureId && standing.get(line.update.featureId);
    if (problem === 'gone' || (problem === 'waiting' && decision.decision === 'approve')) {
      throw conflict('ELEMENT_NOT_ACCEPTED', refOf(line));
    }
  }
}

/** One case for every update id: the same line may not come twice in two cases. */
function canonicalRequest(request: ReviewLinesRequest): ReviewLinesRequest {
  const decisions = request.decisions.map((d) => ({ ...d, updateId: d.updateId.toLowerCase() }));
  const keys = new Set(decisions.map((d) => `${d.updateId}:${d.lineNo}`));
  if (keys.size !== decisions.length) {
    throw new AppError('VALIDATION_FAILED', 'A line appears twice', { reason: 'DUPLICATE_LINE' });
  }
  return { ...request, decisions };
}

/**
 * ADR-069: rejected lines that count again (approved or returned) pass the checks a new recording
 * passes. They run on what the whole request wrote (the transaction rolls back on a refusal), so a
 * rejection in the same request makes room and two lines that do not fit together are refused.
 */
async function refuseRevived(
  tx: LineReviewTx,
  projectId: string,
  pairs: readonly { decision: LineDecisionInput; line: LineFacts }[],
): Promise<void> {
  const revived = pairs
    .filter(({ decision, line }) => line.status === 'rejected' && decision.decision !== 'reject')
    .map(({ line }) => line);
  const held = new Set(revived.flatMap((line) => line.contractorLineId ?? []));
  if (held.size > 0) {
    const exceeded = await tx.contractorLinesExceeded(projectId, [...held]);
    const line = revived.find((l) => l.contractorLineId && exceeded.has(l.contractorLineId));
    if (line) throw conflict('CONTRACTOR_QUANTITY_EXCEEDED', refOf(line));
  }
  const checked = new Set<string>();
  for (const line of revived) {
    const { status, featureType, featureId, designRevisionId } = line.update;
    if (status !== 'rejected' || featureType !== 'cabinet' || featureId === null) continue;
    if (checked.has(line.updateId)) continue;
    checked.add(line.updateId);
    if (await tx.cabinetTakenByOtherDrawing(projectId, designRevisionId, featureId)) {
      throw conflict('CABINET_RECORDED_IN_OTHER_DRAWING', refOf(line));
    }
  }
}

export interface CorrectLineInput {
  projectId: string;
  userId: string;
  scope: ExecutionScope;
  updateId: string;
  lineNo: number;
  request: CorrectReturnedLineRequest;
}

/**
 * ADR-063: the supervisor who recorded a returned line answers it with the right quantity, with
 * its materials (ADR-066). Own line, his sites only; the line goes back to pending. Runs inside
 * the caller's transaction: the web endpoint's own one, or the phone's push (ADR-071), whose op
 * record must commit or roll back with it. Throws `AppError` (409 reasons as on the web).
 */
export async function correctReturnedLine(
  tx: LineReviewTx,
  deps: { clock: Clock; ids: IdGenerator },
  input: CorrectLineInput,
): Promise<LineReviewState> {
  const { projectId, request } = input;
  const ref = { updateId: input.updateId, lineNo: input.lineNo };
  await tx.lockProject(projectId);
  // A line outside his sites is "not found" exactly like an unknown one (ADR-054).
  const [line] = await tx.lockLines(projectId, [ref], input.scope);
  if (!line) throw new AppError('NOT_FOUND', 'Update line not found');
  if (line.recordedBy !== input.userId) throw conflict('NOT_OWN_LINE');
  if (line.status !== 'returned') throw conflict('LINE_NOT_RETURNED');
  if (line.decisionCount !== request.expectedDecisionCount) throw conflict('DECISION_CHANGED');

  // ADR-056: a dimensioned line keeps quantity = L × W × D.
  if (line.dimensions !== null) {
    if (request.dimensions === null) {
      throw new AppError('VALIDATION_FAILED', 'This line needs its dimensions again', {
        reason: 'DIMENSIONS_REQUIRED',
      });
    }
    if (!sameQuantity(volumeOf(request.dimensions), request.quantity)) {
      throw conflict('QUANTITY_NOT_VOLUME', { expected: volumeOf(request.dimensions) });
    }
  } else if (request.dimensions !== null) {
    throw new AppError('VALIDATION_FAILED', 'This line has no dimensions', {
      reason: 'DIMENSIONS_NOT_ALLOWED',
    });
  }
  // The contractor cap (ADR-052, P2-5) holds for the corrected quantity too.
  if (await tx.contractorWouldExceed(projectId, line, request.quantity)) {
    throw new AppError('CONFLICT', 'The contractor quantity would be exceeded', {
      reason: 'CONTRACTOR_QUANTITY_EXCEEDED',
    });
  }

  const materials = await prepareCorrection(
    tx.materials,
    projectId,
    ref,
    request.quantity,
    request.materials,
  );
  if ('unknownId' in materials) {
    throw new AppError('VALIDATION_FAILED', 'Not a material of this line', {
      reason: 'MATERIAL_NOT_FOUND',
      id: materials.unknownId,
    });
  }
  if ('refusal' in materials) {
    throw conflict(materials.refusal.problem, materials.refusal.details);
  }
  // ADR-085: ports only on a box line that records them, none held by another box of the cabinet.
  const { odfPorts } = request;
  if (odfPorts !== null && odfPorts.length > 0) {
    const context = await tx.materials.lineContext(projectId, ref);
    if (!recordsOdfPorts(context)) throw conflict('ODF_PORTS_NOT_ALLOWED');
    if (context.featureId !== null) {
      const taken = await takenPortsRefusal(tx.materials, projectId, context, context.featureId, [
        { index: null, ranges: odfPorts },
      ]);
      if (taken) throw conflict(taken.problem, taken.details);
    }
  }

  // ADR-097: the part stays a works line's place on a route.
  const { part } = request;
  if (
    part !== null &&
    (line.role !== 'work' || !takesPart(line.update.featureType as FeatureType | null))
  ) {
    throw conflict('PART_INVALID');
  }

  const at = deps.clock.now();
  await tx.insertCorrection({
    projectId,
    line,
    quantityAfter: request.quantity,
    dimensions: request.dimensions,
    note: request.note,
    odfPorts,
    part,
    correctorId: input.userId,
    at,
  });
  await tx.appendEvent({
    projectId,
    entity: EVENT_ENTITIES.executionUpdateLine,
    entityId: `${line.updateId}:${line.lineNo}`,
    type: EVENT_TYPES.executionLineCorrected,
    actorId: input.userId,
    payload: {
      updateId: line.updateId,
      lineNo: line.lineNo,
      correctionNo: line.correctionCount + 1,
      quantityBefore: line.quantity,
      quantityAfter: request.quantity,
      dimensions: request.dimensions,
      note: request.note,
      ...(odfPorts === null ? {} : { odfPorts }),
      ...(part === null ? {} : { part }),
    },
  });
  const refusal = await storeCorrection(
    tx.materials,
    deps.ids,
    (event) => tx.appendEvent(event),
    materials.prepared,
    { ...ref, projectId, userId: input.userId, at },
  );
  if (refusal) throw conflict(refusal.problem, refusal.details);
  await tx.refreshUpdateStatus(projectId, line.updateId, at);
  const [state] = await tx.readStates(projectId, [refOf(line)]);
  if (!state) throw new Error('line disappeared inside the transaction');
  return state;
}

/** The web endpoint of a correction (ADR-063): its own transaction around `correctReturnedLine`. */
export class CorrectReturnedLineUseCase {
  constructor(
    private readonly uow: LineReviewUnitOfWork,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  execute(input: CorrectLineInput): Promise<LineReviewState> {
    return this.uow.run((tx) =>
      correctReturnedLine(tx, { clock: this.clock, ids: this.ids }, input),
    );
  }
}
