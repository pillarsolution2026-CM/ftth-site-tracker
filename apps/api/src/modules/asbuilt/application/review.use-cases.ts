import {
  EVENT_ENTITIES,
  EVENT_TYPES,
  isAddKind,
  isDataKind,
  type AsBuiltEdit,
  type AsBuiltReviewRefusal,
} from '@ftth/shared';
import { AppError } from '../../../common/app-error.js';
import type { Clock } from '../../../common/clock.js';
import { dataEditRefusal, decideApproval, decideRejection } from '../domain/review.js';
import type { AsBuiltReviewUnitOfWork, AsBuiltScope } from './ports.js';

const REFUSALS: Record<AsBuiltReviewRefusal, string> = {
  SELF_REVIEW: 'You cannot review an edit you recorded',
  NOT_PENDING: 'The edit was already reviewed',
  STALE_BASE: 'Another edit of this feature was approved since this one was drawn',
  ELEMENT_HAS_WORK: 'Work that is not rejected is recorded on the element',
  BOX_HAS_INSTALLATIONS: 'Installations are recorded on the box',
};

function refuse(refusal: AsBuiltReviewRefusal): never {
  throw new AppError(refusal === 'SELF_REVIEW' ? 'FORBIDDEN' : 'CONFLICT', REFUSALS[refusal], {
    reason: refusal,
  });
}

interface ReviewInput {
  projectId: string;
  editId: string;
  reviewerId: string;
  scope: AsBuiltScope;
}

/** Approves one edit and moves the approved As-Built state forward (ADR-030). */
export class ApproveAsBuiltEditUseCase {
  constructor(
    private readonly uow: AsBuiltReviewUnitOfWork,
    private readonly clock: Clock,
  ) {}

  execute(input: ReviewInput): Promise<AsBuiltEdit> {
    return this.uow.run(async (tx) => {
      await tx.lockProject(input.projectId);
      const edit = await tx.findEditForReview(input.projectId, input.editId, input.scope);
      if (!edit) throw new AppError('NOT_FOUND', 'As-Built edit not found');
      const current = await tx.currentVersions(input.projectId, edit.featureId);
      const decision = decideApproval({
        status: edit.status,
        kind: edit.kind,
        baseVersion: edit.baseVersion,
        editorId: edit.userId,
        reviewerId: input.reviewerId,
        current,
      });
      if (!decision.ok) refuse(decision.refusal);
      const at = this.clock.now();
      if (isDataKind(edit.kind)) {
        const source = await tx.drawingSource(input.projectId, edit.designRevisionId, at);
        const refusal = source === null ? null : dataEditRefusal(source, edit);
        if (refusal !== null) refuse(refusal);
      }
      await tx.markApproved({
        projectId: input.projectId,
        editId: edit.id,
        reviewerId: input.reviewerId,
        approvedVersion: decision.approvedVersion,
        at,
      });
      await tx.applyApproval({
        projectId: input.projectId,
        editId: edit.id,
        approvedVersion: decision.approvedVersion,
      });
      await tx.appendEvent({
        projectId: input.projectId,
        entity: EVENT_ENTITIES.asBuiltEdit,
        entityId: edit.id,
        type: EVENT_TYPES.asBuiltEditApproved,
        actorId: input.reviewerId,
        payload: {
          featureId: edit.featureId,
          kind: edit.kind,
          approvedVersion: decision.approvedVersion,
          lengthM: edit.lengthM,
        },
      });
      return tx.findEdit(input.projectId, edit.id);
    });
  }
}

/** Rejects one edit with a reason. A rejected edit is final (the supervisor records a new one). */
export class RejectAsBuiltEditUseCase {
  constructor(
    private readonly uow: AsBuiltReviewUnitOfWork,
    private readonly clock: Clock,
  ) {}

  execute(input: ReviewInput & { reason: string }): Promise<AsBuiltEdit> {
    return this.uow.run(async (tx) => {
      await tx.lockProject(input.projectId);
      const edit = await tx.findEditForReview(input.projectId, input.editId, input.scope);
      if (!edit) throw new AppError('NOT_FOUND', 'As-Built edit not found');
      const decision = decideRejection({
        status: edit.status,
        editorId: edit.userId,
        reviewerId: input.reviewerId,
      });
      if (!decision.ok) refuse(decision.refusal);
      // ADR-097: a new element takes work at once; the work is decided first.
      if (isAddKind(edit.kind) && (await tx.hasWork(input.projectId, edit.featureId))) {
        refuse('ELEMENT_HAS_WORK');
      }
      await tx.markRejected({
        projectId: input.projectId,
        editId: edit.id,
        reviewerId: input.reviewerId,
        reason: input.reason,
        at: this.clock.now(),
      });
      await tx.appendEvent({
        projectId: input.projectId,
        entity: EVENT_ENTITIES.asBuiltEdit,
        entityId: edit.id,
        type: EVENT_TYPES.asBuiltEditRejected,
        actorId: input.reviewerId,
        payload: { featureId: edit.featureId, kind: edit.kind, reason: input.reason },
      });
      return tx.findEdit(input.projectId, edit.id);
    });
  }
}
