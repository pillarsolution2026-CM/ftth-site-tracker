import {
  buildDrawingState,
  canFinish,
  civilNotFinished,
  dataEditProblem,
  EVENT_ENTITIES,
  EVENT_TYPES,
  GPS_PROPOSAL_MAX_ACCURACY_M,
  installsBox,
  isAddKind,
  isDataKind,
  isGpsProposalFeatureType,
  layerOf,
  lineNeedsDimensions,
  NEW_ELEMENT_CODE_MAX,
  OP_REJECTION_CODES,
  PART_OFF_ROUTE_M,
  recordsOdfPorts,
  scopeKeyOf,
  takesPart,
  takesTick,
  type AsBuiltSupport,
  type CorrectLineOp,
  type OpRejectionCode,
  type OpResult,
  type AsBuiltEdit,
  type ProjectXY,
  type ProposePlacementPointOp,
  type RecordAsBuiltEditOp,
  type RecordUpdateOp,
  type SetElementStateOp,
  type SyncOp,
  workDayOf,
  CLOCK_SKEW_TOLERANCE_MS,
} from '@ftth/shared';
import { AppError } from '../../../common/app-error.js';
import type { Clock, IdGenerator } from '../../../common/clock.js';
import {
  prepareRecording,
  storeRecording,
  type PreparedMaterials,
} from '../../materials/application/line-materials.js';
import { takenPortsRefusal } from '../../materials/application/odf-ports.js';
import { NOTHING_APPROVED } from '../../asbuilt/domain/review.js';
import { newElementData } from '../../asbuilt/domain/drawing-element.js';
import { Decimal } from '../../work-orders/domain/decimal.js';
import {
  dataException,
  foreignKeyViolation,
  triggerViolationMessage,
  uniqueViolation,
} from '../../../db/pg-errors.js';
import { operationHash } from '../domain/op-hash.js';
import { computeAsBuiltFlags, OUTSIDE_DRAWING_TOLERANCE_M } from '../domain/asbuilt-flags.js';
import { computeUpdateFlags } from '../domain/update-flags.js';
import { correctReturnedLine } from './line-review.use-cases.js';
import type {
  ContractorLineFacts,
  ExecutionCapabilities,
  ExecutionScope,
  ExecutionTx,
  ExecutionUnitOfWork,
  FeatureInRevision,
  ItemFacts,
  StoredOperation,
} from './ports.js';

export interface PushInput {
  projectId: string;
  userId: string;
  deviceId: string;
  /** Reach of `execution:write`; null when no assignment grants it. */
  scope: ExecutionScope | null;
  /** Reach of `asbuilt:write` (Phase 4); null when no assignment grants it. */
  asBuiltScope?: ExecutionScope | null;
  ops: readonly SyncOp[];
  /** ADR-097: what the phone can read; absent = built before it. */
  asBuilt?: AsBuiltSupport;
}

/**
 * Operations judged on the whole drawing (ADR-097): it is read and built again for each, under the
 * project lock. They have a budget of their own (`sync-rate-limit.guard.ts`).
 */
export const readsWholeDrawing = (op: SyncOp): boolean =>
  op.kind === 'element_state.set'
    ? op.payload.finished
    : op.kind === 'asbuilt_edit.record'
      ? op.payload.kind === 'cancel' || op.payload.kind === 'convert'
      : op.kind === 'execution_update.record' && op.payload.workType === 'installation';

class Rejection extends Error {
  constructor(
    readonly code: OpRejectionCode,
    readonly details?: Record<string, string>,
  ) {
    super(code);
  }
}

const REJECTION_CODES = new Set<string>(OP_REJECTION_CODES);

/**
 * ADR-071: a refused correction (an `AppError` of the web's rules) as the op's refusal. Anything
 * else (a busy project, a bug) is not the op's fault and is thrown on, so the device retries.
 */
function rejectionOfCorrection(error: unknown): unknown {
  if (!(error instanceof AppError)) return error;
  if (error.code === 'NOT_FOUND') return new Rejection('LINE_NOT_FOUND');
  const details =
    error.details !== null && typeof error.details === 'object'
      ? (error.details as Record<string, unknown>)
      : {};
  const reason = details.reason;
  if (typeof reason !== 'string' || !REJECTION_CODES.has(reason)) return error;
  const numbers = Object.fromEntries(
    Object.entries(details).flatMap(([name, value]) =>
      name !== 'reason' && (typeof value === 'string' || typeof value === 'number')
        ? [[name, String(value)]]
        : [],
    ),
  );
  return new Rejection(
    reason as OpRejectionCode,
    Object.keys(numbers).length > 0 ? numbers : undefined,
  );
}

/**
 * The published code nearest to "a value of this op cannot be stored" (the contract has no code of
 * its own); `details.reason` says what it is.
 */
function invalidDataCode(op: SyncOp): OpRejectionCode {
  if (op.kind === 'asbuilt_edit.record') return 'GEOMETRY_INVALID';
  if (op.kind === 'placement_point.propose' || op.kind === 'element_state.set') {
    return 'FEATURE_NOT_FOUND';
  }
  // ADR-071: a correction — its materials, else "read the line again and correct it again".
  if (op.kind === 'execution_line.correct') {
    return (op.payload.materials ?? []).length > 0 ? 'MATERIAL_DETAIL_INVALID' : 'DECISION_CHANGED';
  }
  return op.payload.lines.some((line) => (line.materials ?? []).length > 0)
    ? 'MATERIAL_DETAIL_INVALID'
    : 'ITEM_NOT_FOUND';
}

/**
 * ADR-083 (owner «المشرف يختار الجزء», 2026-12-23): on a work-order line its contractors split by
 * scope, «الشركة نفسها» names one of those scopes (compared by `scopeKeyOf`) and is stored with the
 * line's own writing of it; on any other line it names none. A phone built before ADR-083 sends no
 * part, so its own-crew work on a split line is refused (OWN_CREW_PART_REQUIRED) until updated.
 */
export function ownCrewParts(
  items: readonly ItemFacts[],
  lines: RecordUpdateOp['payload']['lines'],
): RecordUpdateOp['payload']['lines'] {
  const scopesOf = new Map(items.map((item) => [item.id, item.scopes]));
  return lines.map((line) => {
    if (line.role !== 'work' || line.performer?.kind !== 'self') return line;
    const scopes = scopesOf.get(line.workOrderItemId) ?? [];
    const key = scopeKeyOf(line.performer.scope);
    if (scopes.length === 0) {
      if (key !== null) throw new Rejection('OWN_CREW_PART_NOT_FOUND');
      return line;
    }
    if (key === null) throw new Rejection('OWN_CREW_PART_REQUIRED');
    const part = scopes.find((scope) => scope.scopeKey === key);
    if (!part) throw new Rejection('OWN_CREW_PART_NOT_FOUND');
    return { ...line, performer: { kind: 'self', scope: part.scope } };
  });
}

/**
 * The part of a works line its performer did: the contractor line's scope or the own crew's part
 * (ADR-083); null = the line given whole.
 */
function performerScope(
  line: RecordUpdateOp['payload']['lines'][number],
  contractorLines: ReadonlyMap<string, ContractorLineFacts>,
): string | null {
  if (line.performer?.kind === 'contractor') {
    return contractorLines.get(line.performer.contractorLineId)?.scope ?? null;
  }
  return line.performer?.scope ?? null;
}

/** The points marked on the route by the lines of an update (ADR-097). */
function markedPoints(lines: RecordUpdateOp['payload']['lines']): ProjectXY[] {
  return lines.flatMap(({ part }) =>
    part?.kind === 'between' ? [part.from, part.to] : part?.kind === 'point' ? [part.at] : [],
  );
}

/** The refusals a phone built before ADR-097 can reach, as the nearest one it knows. */
function readableBefore097(result: OpResult): OpResult {
  return result.outcome === 'rejected' && result.code === 'ELEMENT_CANCELLED'
    ? { ...result, code: 'FEATURE_NOT_FOUND' }
    : result;
}

/** The event's lines: every material with the id it was stored under. */
function linesWithMaterialIds(
  lines: RecordUpdateOp['payload']['lines'],
  stored: PreparedMaterials | null,
) {
  if (!stored) return lines;
  return lines.map((line, index) => {
    const ids = stored.saved.filter((m) => m.lineNo === index + 1).map((m) => m.id);
    if (!line.materials || ids.length === 0) return line;
    return { ...line, materials: line.materials.map((m, i) => ({ id: ids[i], ...m })) };
  });
}

/**
 * Applies a device's outbox batch (ADR-024). Each operation runs in its own transaction, so one
 * refused operation never blocks the rest, and every result is final for that `clientOpId`.
 */
const PROPOSAL_HANDLE_MAX = 64;
const PROPOSAL_CODE_MAX = 200;

export class PushSyncUseCase {
  constructor(
    private readonly uow: ExecutionUnitOfWork,
    private readonly capabilities: ExecutionCapabilities,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  async execute(input: PushInput): Promise<OpResult[]> {
    const results: OpResult[] = [];
    for (const op of input.ops) results.push(await this.applyOnce(input, op));
    return input.asBuilt === '2' ? results : results.map(readableBefore097);
  }

  private async applyOnce(input: PushInput, op: SyncOp): Promise<OpResult> {
    const hash = operationHash(op);
    try {
      return await this.uow.run((tx) => this.apply(tx, input, op, hash));
    } catch (error) {
      if (error instanceof Rejection) {
        // Rolled back and not stored: the device may fix the cause (e.g. a site is given to him)
        // and send a new op.
        return {
          clientOpId: op.clientOpId,
          outcome: 'rejected',
          code: error.code,
          ...(error.details ? { details: error.details } : {}),
        };
      }
      // The DB backstop of the contractor cap (migration 0027) disagreed with the API check:
      // reject this op instead of failing the whole batch (security review, low 4).
      const trigger = triggerViolationMessage(error);
      if (trigger?.startsWith('contractor quantity exceeded')) {
        return {
          clientOpId: op.clientOpId,
          outcome: 'rejected',
          code: 'CONTRACTOR_QUANTITY_EXCEEDED',
        };
      }
      // ADR-057 backstop (migration 0031).
      if (trigger?.startsWith('contractor not registered on the work date')) {
        return {
          clientOpId: op.clientOpId,
          outcome: 'rejected',
          code: 'CONTRACTOR_NOT_REGISTERED_ON_DATE',
        };
      }
      if (
        trigger?.startsWith('the contractor line belongs to another work-order line') ||
        foreignKeyViolation(error) === 'execution_update_lines_contractor_line_fkey'
      ) {
        return {
          clientOpId: op.clientOpId,
          outcome: 'rejected',
          code: 'CONTRACTOR_LINE_NOT_FOUND',
        };
      }
      // ADR-069: a value the database cannot store would fail again on every resend.
      if (dataException(error)) {
        return {
          clientOpId: op.clientOpId,
          outcome: 'rejected',
          code: invalidDataCode(op),
          details: { reason: 'INVALID_DATA' },
        };
      }
      const violated = uniqueViolation(error);
      // The same photo id raced in from a push to another project (per-project locks).
      if (violated === 'execution_photos_pkey') {
        return { clientOpId: op.clientOpId, outcome: 'rejected', code: 'PHOTO_ID_REUSED' };
      }
      // The same new feature id raced in from a push to another project (per-project locks).
      if (violated === 'asbuilt_edits_one_add_idx' || violated === 'features_pkey') {
        return { clientOpId: op.clientOpId, outcome: 'rejected', code: 'FEATURE_ID_REUSED' };
      }
      // A concurrent resend of the same op committed first: answer as a resend.
      if (
        violated === 'sync_operations_pkey' ||
        violated === 'execution_updates_client_op_id_key' ||
        violated === 'asbuilt_edits_client_op_id_key' ||
        violated === 'element_stage_states_client_op_id_key' ||
        violated === 'gps_point_proposals_client_op_id_key'
      ) {
        return this.uow.run(async (tx) => {
          const stored = await tx.findOperation(op.clientOpId);
          if (!stored) throw error;
          return this.resendResult(input, op, hash, stored);
        });
      }
      throw error;
    }
  }

  /** The op id was seen before: the same op again is a duplicate, anything else a reused id. */
  private resendResult(
    input: PushInput,
    op: SyncOp,
    hash: string,
    stored: StoredOperation,
  ): OpResult {
    const same =
      stored.projectId === input.projectId &&
      stored.userId === input.userId &&
      stored.deviceId === input.deviceId &&
      stored.payloadSha256 === hash;
    if (!same || stored.result.outcome === 'rejected') {
      return { clientOpId: op.clientOpId, outcome: 'rejected', code: 'OP_ID_REUSED' };
    }
    return { clientOpId: op.clientOpId, outcome: 'duplicate', updateId: stored.result.updateId };
  }

  private async apply(
    tx: ExecutionTx,
    input: PushInput,
    op: SyncOp,
    hash: string,
  ): Promise<OpResult> {
    await tx.lockProject(input.projectId);
    const stored = await tx.findOperation(op.clientOpId);
    if (stored) return this.resendResult(input, op, hash, stored);

    if (op.kind === 'asbuilt_edit.record') return this.recordAsBuilt(tx, input, op, hash);
    if (op.kind === 'placement_point.propose') return this.proposePoint(tx, input, op, hash);
    if (op.kind === 'execution_line.correct') return this.correctLine(tx, input, op, hash);
    // No assignment grants `execution:write`: nothing is in reach (fail closed).
    if (!input.scope) {
      throw new Rejection(
        op.payload.featureId === null ? 'DRAWING_OUT_OF_SCOPE' : 'FEATURE_OUT_OF_SCOPE',
      );
    }
    if (op.kind === 'element_state.set') return this.setState(tx, input, input.scope, op, hash);
    return this.record(tx, input, input.scope, op, hash);
  }

  private async record(
    tx: ExecutionTx,
    input: PushInput,
    scope: ExecutionScope,
    op: RecordUpdateOp,
    hash: string,
  ): Promise<OpResult> {
    const { projectId } = input;
    const { payload } = op;

    // ADR-057: the day the work was done (Africa/Cairo). Today or earlier, by the server's clock
    // with the usual clock tolerance (a phone a few minutes fast at midnight is not refused for
    // good); an op from a phone built before ADR-057 carries none and keeps the day it was saved on
    // (ADR-069: never a future one either).
    const workDate = payload.workDate ?? workDayOf(new Date(op.capturedAt));
    const latestDay = workDayOf(new Date(this.clock.now().getTime() + CLOCK_SKEW_TOLERANCE_MS));
    if (workDate > latestDay) {
      throw new Rejection('WORK_DATE_IN_FUTURE');
    }

    // ADR-056: a «التخطيط» update (no element) is recorded on a drawing of one of his sites.
    const { featureId } = payload;
    const target =
      featureId === null
        ? await this.planningTarget(
            tx,
            projectId,
            scope,
            payload.drawingId,
            payload.designRevisionId,
          )
        : await this.elementTarget(tx, projectId, scope, featureId, payload.designRevisionId);

    const itemIds = [...new Set(payload.lines.map((line) => line.workOrderItemId))];
    const items = await tx.findItems(projectId, itemIds, scope);
    if (items.length !== itemIds.length) throw new Rejection('ITEM_NOT_FOUND');
    if (items.some((item) => item.workType !== payload.workType)) {
      throw new Rejection('ITEM_WORK_TYPE_MISMATCH');
    }
    this.checkDimensions(items, payload.lines);
    this.checkParts(target, payload.lines);
    const contractorLines = await this.checkContractorLines(tx, projectId, payload.lines, workDate);
    const lines = ownCrewParts(items, payload.lines);
    if (await tx.anyPhotoExists(payload.photos.map((photo) => photo.photoId))) {
      throw new Rejection('PHOTO_ID_REUSED');
    }

    const { revisionIsLatest, featureInLatestRevision } = await this.againstLatest(
      tx,
      projectId,
      scope,
      featureId,
      payload.designRevisionId,
    );
    const materials = await this.prepareMaterials(
      tx,
      projectId,
      { ...payload, lines },
      target,
      items,
      contractorLines,
    );
    await this.checkOdfPorts(tx, projectId, { ...payload, lines }, target, items, contractorLines);
    const gpsDistanceM =
      payload.gps && featureId !== null
        ? await tx.gpsDistanceM(projectId, payload.designRevisionId, featureId, payload.gps)
        : null;
    const receivedAt = this.clock.now();
    const capturedAt = new Date(op.capturedAt);
    const points = markedPoints(lines);
    const flags = computeUpdateFlags({
      capturedAt,
      receivedAt,
      revisionPublishedAt: target.revisionPublishedAt,
      gpsDistanceM,
      gpsWarningDistanceM: this.capabilities.gpsWarningDistanceM(),
      itemOverrun: await tx.wouldOverrun(projectId, lines),
      revisionIsLatest,
      featureInLatestRevision,
      onDrawing: featureId === null,
      partMissing:
        payload.workType !== 'planning' &&
        takesPart(target.featureType) &&
        lines.some((line) => line.role === 'work' && !line.part),
      partOffRoute:
        featureId !== null &&
        points.length > 0 &&
        (await tx.pointsOffRoute(
          projectId,
          payload.designRevisionId,
          featureId,
          points,
          PART_OFF_ROUTE_M,
        )),
      civilNotFinished:
        featureId !== null &&
        payload.workType === 'installation' &&
        (await this.civilOpen(tx, projectId, payload.designRevisionId, featureId, receivedAt)),
    });

    const updateId = this.ids.next();
    const result: OpResult = { clientOpId: op.clientOpId, outcome: 'applied', updateId };
    await tx.insertOperation({
      clientOpId: op.clientOpId,
      projectId,
      userId: input.userId,
      deviceId: input.deviceId,
      kind: op.kind,
      payloadSha256: hash,
      result,
      receivedAt,
    });
    await tx.insertUpdate({
      id: updateId,
      projectId,
      clientOpId: op.clientOpId,
      featureId,
      featureType: target.featureType,
      drawingId: featureId === null ? payload.drawingId : null,
      designRevisionId: payload.designRevisionId,
      workType: payload.workType,
      userId: input.userId,
      deviceId: input.deviceId,
      capturedAt,
      workDate,
      receivedAt,
      label: payload.label,
      note: payload.note,
      gps: payload.gps ? { ...payload.gps, at: new Date(payload.gps.at) } : null,
      flags,
      acknowledgedWarnings: payload.acknowledgedWarnings,
      lines,
      photos: payload.photos.map((photo) => ({
        photoId: photo.photoId,
        requirementKey: photo.requirementKey,
        sha256: photo.sha256,
        sizeBytes: photo.sizeBytes,
        takenAt: new Date(photo.takenAt),
        gps: photo.gps,
      })),
    });
    if (materials) {
      const refusal = await storeRecording(tx.materials, materials, {
        projectId,
        updateId,
        userId: input.userId,
        at: receivedAt,
      });
      if (refusal) throw new Rejection(refusal.problem, refusal.details);
    }
    await tx.appendEvent({
      projectId,
      entity: EVENT_ENTITIES.executionUpdate,
      entityId: updateId,
      type: EVENT_TYPES.executionUpdateRecorded,
      actorId: input.userId,
      payload: {
        clientOpId: op.clientOpId,
        deviceId: input.deviceId,
        featureId,
        drawingId: featureId === null ? payload.drawingId : null,
        designRevisionId: payload.designRevisionId,
        workType: payload.workType,
        capturedAt: op.capturedAt,
        workDate,
        lines: linesWithMaterialIds(lines, materials),
        photoIds: payload.photos.map((photo) => photo.photoId),
        flags,
      },
    });
    return result;
  }

  /**
   * How the revision the phone worked on stands against the drawing's latest one. An older revision
   * must not widen the supervisor's reach: when the element is still in the latest revision, it must
   * be in scope there too (security review, Phase 3).
   */
  private async againstLatest(
    tx: ExecutionTx,
    projectId: string,
    scope: ExecutionScope,
    featureId: string | null,
    designRevisionId: string,
  ): Promise<{ revisionIsLatest: boolean; featureInLatestRevision: boolean }> {
    const latest = await tx.latestPublishedRevision(projectId, designRevisionId);
    const revisionIsLatest = latest?.id === designRevisionId;
    if (featureId === null || revisionIsLatest) {
      return { revisionIsLatest, featureInLatestRevision: true };
    }
    const featureInLatestRevision =
      latest !== null && (await tx.featureInRevision(projectId, latest.id, featureId));
    if (
      latest &&
      featureInLatestRevision &&
      !(await tx.featureInScope(projectId, latest.id, featureId, scope))
    ) {
      throw new Rejection('FEATURE_OUT_OF_SCOPE');
    }
    return { revisionIsLatest, featureInLatestRevision };
  }

  /** ADR-097: only a works line on a route says which part of it was done. */
  private checkParts(target: FeatureInRevision, lines: RecordUpdateOp['payload']['lines']): void {
    const wrong = lines.findIndex(
      (line) => line.part && (line.role !== 'work' || !takesPart(target.featureType)),
    );
    if (wrong >= 0) throw new Rejection('PART_INVALID', { line: String(wrong) });
  }

  private async civilOpen(
    tx: ExecutionTx,
    projectId: string,
    revisionId: string,
    featureId: string,
    at: Date,
  ): Promise<boolean> {
    const source = await tx.drawingSource(projectId, revisionId, at);
    return source !== null && civilNotFinished(buildDrawingState(source), featureId);
  }

  /**
   * ADR-097: «المدني خلص» / «التركيبات خلصت» / «الحفر مشترك» on an element of the caller's sites. A
   * tick is refused while something it stands for is left (`drawing-stages.ts` says what), and
   * taking one back always goes through.
   */
  private async setState(
    tx: ExecutionTx,
    input: PushInput,
    scope: ExecutionScope,
    op: SetElementStateOp,
    hash: string,
  ): Promise<OpResult> {
    const { projectId, userId, deviceId } = input;
    const { payload } = op;
    const { featureId, designRevisionId, stage, finished, sharedDig } = payload;
    const target = await this.elementTarget(tx, projectId, scope, featureId, designRevisionId);
    await this.againstLatest(tx, projectId, scope, featureId, designRevisionId);
    if (sharedDig && !takesPart(target.featureType)) throw new Rejection('STAGE_NOT_READY');
    // Before the whole drawing is read: a box, a joint… has no «خلص» of its own.
    const ticked = target.featureType !== null && takesTick(target.featureType, stage);
    if (finished && !ticked) throw new Rejection('STAGE_NOT_READY');
    const receivedAt = this.clock.now();
    if (finished) {
      const source = await tx.drawingSource(projectId, designRevisionId, receivedAt);
      const ready =
        source !== null &&
        canFinish(
          buildDrawingState({
            ...source,
            ticks: [
              ...source.ticks.filter((t) => t.featureId !== featureId || t.stage !== stage),
              { featureId, stage, finished: false, sharedDig, byName: '', at: op.capturedAt },
            ],
          }),
          featureId,
          stage,
        );
      if (!ready) throw new Rejection('STAGE_NOT_READY');
    }

    const stateId = this.ids.next();
    const result: OpResult = { clientOpId: op.clientOpId, outcome: 'applied', updateId: stateId };
    await tx.insertOperation({
      clientOpId: op.clientOpId,
      projectId,
      userId,
      deviceId,
      kind: op.kind,
      payloadSha256: hash,
      result,
      receivedAt,
    });
    await tx.insertElementState({
      ...payload,
      id: stateId,
      projectId,
      clientOpId: op.clientOpId,
      userId,
      deviceId,
      capturedAt: new Date(op.capturedAt),
      receivedAt,
    });
    await tx.appendEvent({
      projectId,
      entity: EVENT_ENTITIES.elementState,
      entityId: stateId,
      type: EVENT_TYPES.elementStateSet,
      actorId: userId,
      payload: { clientOpId: op.clientOpId, deviceId, ...payload, capturedAt: op.capturedAt },
    });
    return result;
  }

  /**
   * ADR-066: the materials of the lines, checked and frozen; null when the op carries none and no
   * line installs a box. ADR-084: a works line that installs a box (`installsBox`, by its
   * performer's part) is checked even without materials, so it is refused without its box.
   */
  private async prepareMaterials(
    tx: ExecutionTx,
    projectId: string,
    payload: RecordUpdateOp['payload'],
    target: FeatureInRevision,
    items: readonly ItemFacts[],
    contractorLines: ReadonlyMap<string, ContractorLineFacts>,
  ): Promise<PreparedMaterials | null> {
    const mains = new Map(items.map((item) => [item.id, item.group?.main ?? null]));
    const capacities = new Map(items.map((item) => [item.id, item.cores ?? null]));
    const lines = payload.lines.flatMap((line, index) => {
      const { workOrderItemId, quantity, materials = [] } = line;
      const main = mains.get(workOrderItemId) ?? null;
      const cores = capacities.get(workOrderItemId) ?? null;
      const boxInstall =
        line.role === 'work' &&
        installsBox({
          featureType: target.featureType,
          main,
          scope: performerScope(line, contractorLines),
        });
      return materials.length === 0 && !boxInstall
        ? []
        : [{ index, main, quantity, materials, boxInstall, cores }];
    });
    if (lines.length === 0) return null;
    const planned = await prepareRecording(
      tx.materials,
      this.ids,
      {
        projectId,
        revisionId: payload.designRevisionId,
        featureId: payload.featureId,
        featureType: target.featureType,
        planning: payload.featureId === null || payload.workType === 'planning',
      },
      lines,
    );
    if ('refusal' in planned) {
      throw new Rejection(planned.refusal.problem, planned.refusal.details);
    }
    return planned.prepared;
  }

  /**
   * ADR-085: ports only on a box line that records them (`recordsOdfPorts`, by its performer's
   * part), and none another box of the same cabinet already holds.
   */
  private async checkOdfPorts(
    tx: ExecutionTx,
    projectId: string,
    payload: RecordUpdateOp['payload'],
    target: FeatureInRevision,
    items: readonly ItemFacts[],
    contractorLines: ReadonlyMap<string, ContractorLineFacts>,
  ): Promise<void> {
    const mains = new Map(items.map((item) => [item.id, item.group?.main ?? null]));
    const lines = payload.lines.flatMap((line, index) => {
      const ranges = line.odfPorts ?? [];
      if (ranges.length === 0) return [];
      const allowed =
        line.role === 'work' &&
        recordsOdfPorts({
          featureType: target.featureType,
          main: mains.get(line.workOrderItemId) ?? null,
          scope: performerScope(line, contractorLines),
        });
      if (!allowed) throw new Rejection('ODF_PORTS_NOT_ALLOWED', { line: String(index) });
      return [{ index, ranges }];
    });
    const { featureId } = payload;
    if (lines.length === 0 || featureId === null) return;
    const place = await tx.materials.placeOf(projectId, payload.designRevisionId, featureId);
    const refusal = await takenPortsRefusal(tx.materials, projectId, place, featureId, lines);
    if (refusal) throw new Rejection(refusal.problem, refusal.details);
  }

  /** The tapped element: drawn in a published revision and in the caller's sites. */
  private async elementTarget(
    tx: ExecutionTx,
    projectId: string,
    scope: ExecutionScope,
    featureId: string,
    designRevisionId: string,
  ): Promise<FeatureInRevision> {
    const feature = await tx.featureInPublishedRevision(projectId, designRevisionId, featureId);
    if (!feature) {
      const exists = await tx.featureExists(projectId, featureId);
      throw new Rejection(exists ? 'REVISION_NOT_PUBLISHED' : 'FEATURE_NOT_FOUND');
    }
    if (!(await tx.featureInScope(projectId, designRevisionId, featureId, scope))) {
      throw new Rejection('FEATURE_OUT_OF_SCOPE');
    }
    if (feature.cancelled) throw new Rejection('ELEMENT_CANCELLED');
    // ADR-058: a cabinet shared by the General and a Secondary takes its work in one drawing.
    if (
      feature.featureType === 'cabinet' &&
      (await tx.cabinetTakenByOtherDrawing(projectId, designRevisionId, featureId))
    ) {
      throw new Rejection('CABINET_RECORDED_IN_OTHER_DRAWING');
    }
    return feature;
  }

  /**
   * ADR-056: the «التخطيط» button records on a published drawing of the project, inside the
   * caller's sites (ADR-054; a drawing without a site is never in a site scope), on a published
   * revision of that very drawing. Check order: drawing, scope, revision.
   */
  private async planningTarget(
    tx: ExecutionTx,
    projectId: string,
    scope: ExecutionScope,
    drawingId: string | null,
    designRevisionId: string,
  ): Promise<FeatureInRevision> {
    const drawing = drawingId === null ? null : await tx.planningDrawing(projectId, drawingId);
    if (!drawing || drawingId === null) throw new Rejection('DRAWING_NOT_FOUND');
    if (
      scope.kind === 'sites' &&
      (drawing.siteId === null || !scope.siteIds.includes(drawing.siteId))
    ) {
      throw new Rejection('DRAWING_OUT_OF_SCOPE');
    }
    const revision = await tx.publishedRevisionOfDrawing(projectId, drawingId, designRevisionId);
    if (!revision) throw new Rejection('REVISION_NOT_PUBLISHED');
    return { featureType: null, revisionPublishedAt: revision.publishedAt };
  }

  /**
   * ADR-056: a work line of a digging m3 line carries length, width and depth; no other line does.
   * (That the quantity equals their product is checked by the schema.)
   */
  private checkDimensions(
    items: readonly ItemFacts[],
    lines: RecordUpdateOp['payload']['lines'],
  ): void {
    const byId = new Map(items.map((item) => [item.id, item]));
    for (const line of lines) {
      if (line.role !== 'work') continue;
      const item = byId.get(line.workOrderItemId);
      if (!item) continue;
      const needs = lineNeedsDimensions(item.unit, item.group);
      if (needs && line.dimensions === null) throw new Rejection('DIMENSIONS_REQUIRED');
      if (!needs && line.dimensions !== null) throw new Rejection('DIMENSIONS_NOT_ALLOWED');
    }
  }

  /**
   * ADR-052: a contractor line of a work line must be a line of that same work-order line in this
   * project, and the work on it (pending + approved, plus this op) stays within its quantity.
   * `self` has no cap. The rows are locked until the end of the transaction. ADR-057: the
   * contractor must be registered on the work order on or before the work date.
   */
  private async checkContractorLines(
    tx: ExecutionTx,
    projectId: string,
    lines: RecordUpdateOp['payload']['lines'],
    workDate: string,
  ): Promise<Map<string, ContractorLineFacts>> {
    const wanted = lines.flatMap((line) =>
      line.role === 'work' && line.performer?.kind === 'contractor'
        ? [{ contractorLineId: line.performer.contractorLineId, line }]
        : [],
    );
    if (wanted.length === 0) return new Map();
    const ids = [...new Set(wanted.map((entry) => entry.contractorLineId))];
    const facts = new Map(
      (await tx.lockContractorLines(projectId, ids)).map((row) => [row.id, row]),
    );
    const adding = new Map<string, Decimal>();
    for (const { contractorLineId, line } of wanted) {
      const row = facts.get(contractorLineId);
      if (!row || row.workOrderItemId !== line.workOrderItemId) {
        throw new Rejection('CONTRACTOR_LINE_NOT_FOUND');
      }
      if (row.registeredOn > workDate) throw new Rejection('CONTRACTOR_NOT_REGISTERED_ON_DATE');
      adding.set(
        contractorLineId,
        (adding.get(contractorLineId) ?? Decimal.zero).add(Decimal.parse(line.quantity)),
      );
    }
    for (const [contractorLineId, quantity] of adding) {
      const row = facts.get(contractorLineId);
      if (!row) throw new Rejection('CONTRACTOR_LINE_NOT_FOUND');
      if (
        Decimal.parse(row.recordedQuantity).add(quantity).compare(Decimal.parse(row.quantity)) > 0
      ) {
        throw new Rejection('CONTRACTOR_QUANTITY_EXCEEDED');
      }
    }
    return facts;
  }

  /**
   * A supervisor's GPS fix for a point item of the published drawing (ADR-037). ADR-054: only for a
   * feature of one of his sites (the owner replaced "an item in any zone"); the caller needs
   * `execution:write` (a null scope refuses). The PM decides later; nothing else changes.
   */
  /**
   * ADR-071: the phone answers a returned line offline. The same rules as the web endpoint
   * (`correctReturnedLine`), in this op's transaction so the op record and the correction commit
   * together; a refusal is final for this `clientOpId` like any other.
   */
  private async correctLine(
    tx: ExecutionTx,
    input: PushInput,
    op: CorrectLineOp,
    hash: string,
  ): Promise<OpResult> {
    // No assignment grants `execution:write`: no line is in reach (fail closed).
    if (!input.scope) throw new Rejection('LINE_NOT_FOUND');
    const { updateId, lineNo, ...request } = op.payload;
    const canonicalUpdateId = updateId.toLowerCase();
    try {
      await correctReturnedLine(
        tx.lineReview,
        { clock: this.clock, ids: this.ids },
        {
          projectId: input.projectId,
          userId: input.userId,
          scope: input.scope,
          updateId: canonicalUpdateId,
          lineNo,
          request: {
            ...request,
            materials:
              request.materials?.map((material) => ({
                ...material,
                id: material.id === null ? null : material.id.toLowerCase(),
              })) ?? null,
          },
        },
      );
    } catch (error) {
      throw rejectionOfCorrection(error);
    }
    const result: OpResult = {
      clientOpId: op.clientOpId,
      outcome: 'applied',
      updateId: canonicalUpdateId,
    };
    await tx.insertOperation({
      clientOpId: op.clientOpId,
      projectId: input.projectId,
      userId: input.userId,
      deviceId: input.deviceId,
      kind: op.kind,
      payloadSha256: hash,
      result,
      receivedAt: this.clock.now(),
    });
    return result;
  }

  private async proposePoint(
    tx: ExecutionTx,
    input: PushInput,
    op: ProposePlacementPointOp,
    hash: string,
  ): Promise<OpResult> {
    const { projectId } = input;
    const { payload } = op;
    if (!input.scope) throw new Rejection('FEATURE_OUT_OF_SCOPE');

    const target = await tx.proposalTarget(projectId, payload.designRevisionId, payload.featureId);
    if (!target) {
      const exists = await tx.featureExists(projectId, payload.featureId);
      throw new Rejection(exists ? 'REVISION_NOT_PUBLISHED' : 'FEATURE_NOT_FOUND');
    }
    if (
      !(await tx.featureInScope(
        projectId,
        payload.designRevisionId,
        payload.featureId,
        input.scope,
      ))
    ) {
      throw new Rejection('FEATURE_OUT_OF_SCOPE');
    }
    if (!isGpsProposalFeatureType(target.featureType)) {
      throw new Rejection('FEATURE_TYPE_NOT_ALLOWED');
    }
    // Handles longer than the column cannot come from a real DXF; refuse instead of a database
    // error that would make the device resend forever (security review L2).
    if (target.handle.length > PROPOSAL_HANDLE_MAX) throw new Rejection('FEATURE_NOT_FOUND');
    if (payload.fix.accuracyM > GPS_PROPOSAL_MAX_ACCURACY_M) {
      throw new Rejection('GPS_ACCURACY_TOO_LOW');
    }
    if (payload.photo && (await tx.anyPhotoExists([payload.photo.photoId]))) {
      throw new Rejection('PHOTO_ID_REUSED');
    }

    const receivedAt = this.clock.now();
    const proposalId = this.ids.next();
    const result: OpResult = {
      clientOpId: op.clientOpId,
      outcome: 'applied',
      updateId: proposalId,
    };
    await tx.insertOperation({
      clientOpId: op.clientOpId,
      projectId,
      userId: input.userId,
      deviceId: input.deviceId,
      kind: op.kind,
      payloadSha256: hash,
      result,
      receivedAt,
    });
    await tx.insertGpsProposal({
      id: proposalId,
      projectId,
      clientOpId: op.clientOpId,
      designRevisionId: payload.designRevisionId,
      featureId: payload.featureId,
      cadFileId: target.cadFileId,
      handle: target.handle,
      featureType: target.featureType,
      code: target.code === null ? null : target.code.slice(0, PROPOSAL_CODE_MAX),
      fix: { ...payload.fix, at: new Date(payload.fix.at) },
      receivedAt,
      proposedBy: input.userId,
      deviceId: input.deviceId,
      note: payload.note,
      photo: payload.photo
        ? {
            photoId: payload.photo.photoId,
            requirementKey: payload.photo.requirementKey,
            sha256: payload.photo.sha256,
            sizeBytes: payload.photo.sizeBytes,
            takenAt: new Date(payload.photo.takenAt),
            gps: payload.photo.gps,
          }
        : null,
    });
    await tx.appendEvent({
      projectId,
      entity: EVENT_ENTITIES.gpsProposal,
      entityId: proposalId,
      type: EVENT_TYPES.gpsProposalReceived,
      actorId: input.userId,
      payload: {
        clientOpId: op.clientOpId,
        deviceId: input.deviceId,
        designRevisionId: payload.designRevisionId,
        featureId: payload.featureId,
        cadFileId: target.cadFileId,
        handle: target.handle,
        lat: payload.fix.lat,
        lon: payload.fix.lon,
        accuracyM: payload.fix.accuracyM,
        photoId: payload.photo?.photoId ?? null,
      },
    });
    return result;
  }

  /**
   * One As-Built edit (ADR-030). Check order, first failure wins (phase-4 contracts): write
   * permission, published revision, target (new id for adds; known feature for the rest), tool
   * versus feature kind, geometry validity, site scope, then what the drawing itself does not allow
   * (ADR-097: a cancelled element, recorded work, a layer it does not have). Flags are never a
   * rejection.
   */
  private async recordAsBuilt(
    tx: ExecutionTx,
    input: PushInput,
    op: RecordAsBuiltEditOp,
    hash: string,
  ): Promise<OpResult> {
    const { projectId } = input;
    const { payload } = op;
    const scope = input.asBuiltScope ?? null;
    if (!scope) throw new Rejection('FEATURE_OUT_OF_SCOPE');

    const revision = await tx.publishedRevision(projectId, payload.designRevisionId);
    if (!revision) throw new Rejection('REVISION_NOT_PUBLISHED');

    let featureType: AsBuiltEdit['featureType'];
    let origin: 'design' | 'added' | 'new';
    let cancelled = false;
    if (payload.kind === 'add_route' || payload.kind === 'add_symbol') {
      if (await tx.featureIdTaken(payload.featureId)) throw new Rejection('FEATURE_ID_REUSED');
      featureType = payload.kind === 'add_route' ? 'route' : payload.featureType;
      origin = 'new';
    } else {
      const target = await tx.asBuiltTarget(projectId, payload.featureId);
      if (!target) throw new Rejection('FEATURE_NOT_FOUND');
      if (
        target.origin === 'design' &&
        !(await tx.featureInRevision(projectId, payload.designRevisionId, payload.featureId))
      ) {
        throw new Rejection('REVISION_NOT_PUBLISHED');
      }
      if (
        (payload.kind === 'move' && target.featureType === 'route') ||
        (payload.kind === 'reshape' && target.featureType !== 'route')
      ) {
        throw new Rejection('GEOMETRY_KIND_MISMATCH');
      }
      featureType = target.featureType;
      origin = target.origin;
      cancelled = target.cancelled === true;
    }

    const geometry = 'geometry' in payload ? payload.geometry : null;
    if (geometry) {
      const facts = await tx.geometryFacts(revision.crsEpsg, geometry);
      if (!facts.valid || (featureType === 'route' && !(facts.lengthM > 0))) {
        throw new Rejection('GEOMETRY_INVALID');
      }
    }

    const latest = await tx.latestPublishedRevision(projectId, payload.designRevisionId);
    const revisionIsLatest = latest?.id === payload.designRevisionId;
    // Added features are not drawn in any design revision: they cannot be "removed" from one.
    const featureInLatestRevision =
      origin !== 'design' || revisionIsLatest
        ? true
        : latest !== null && (await tx.featureInRevision(projectId, latest.id, payload.featureId));

    if (scope.kind === 'sites') {
      if (origin === 'design') {
        const inScope = await tx.featureInScope(
          projectId,
          payload.designRevisionId,
          payload.featureId,
          scope,
        );
        if (!inScope) throw new Rejection('FEATURE_OUT_OF_SCOPE');
        // An older revision must not widen the reach (Phase 3 L8): still in the latest, then in scope there too.
        if (
          latest &&
          !revisionIsLatest &&
          featureInLatestRevision &&
          !(await tx.featureInScope(projectId, latest.id, payload.featureId, scope))
        ) {
          throw new Rejection('FEATURE_OUT_OF_SCOPE');
        }
      } else if (origin === 'added') {
        if (!(await tx.addedFeatureInScope(projectId, payload.featureId, scope))) {
          throw new Rejection('FEATURE_OUT_OF_SCOPE');
        }
      } else if (!(await tx.revisionInScope(projectId, payload.designRevisionId, scope))) {
        // A new feature is added on a drawing of one of his sites (it is linked to a site through it).
        throw new Rejection('FEATURE_OUT_OF_SCOPE');
      }
    }

    const receivedAt = this.clock.now();
    const capturedAt = new Date(op.capturedAt);
    if (cancelled && payload.kind !== 'restore') throw new Rejection('ELEMENT_CANCELLED');
    if (payload.kind === 'convert' && featureType !== 'box' && featureType !== 'ring') {
      throw new Rejection('CONVERT_NOT_ALLOWED');
    }
    if (isDataKind(payload.kind) && payload.kind !== 'restore' && payload.kind !== 'change') {
      const source = await tx.drawingSource(projectId, payload.designRevisionId, receivedAt);
      const problem =
        source === null
          ? null
          : dataEditProblem(buildDrawingState(source), payload.featureId, {
              kind: payload.kind,
              convertTo: payload.kind === 'convert' ? payload.to : null,
            });
      if (problem !== null) throw new Rejection(problem);
    }
    const added =
      payload.kind === 'add_route' || payload.kind === 'add_symbol'
        ? await this.newElement(tx, projectId, revision.crsEpsg, featureType, payload)
        : null;
    const baseVersion = 'baseVersion' in payload ? payload.baseVersion : null;
    // Sites have no boundary: a supervisor's geometry is kept to its drawing by review (flag only).
    const outsideDrawing =
      scope.kind === 'sites' &&
      geometry !== null &&
      (await tx.geometryOutsideDrawing(
        projectId,
        payload.designRevisionId,
        revision.crsEpsg,
        geometry,
        OUTSIDE_DRAWING_TOLERANCE_M,
      ));
    const flags = computeAsBuiltFlags({
      outsideDrawing,
      kind: payload.kind,
      baseVersion,
      current: isAddKind(payload.kind)
        ? NOTHING_APPROVED
        : await tx.approvedVersions(projectId, payload.featureId),
      capturedAt,
      receivedAt,
      revisionIsLatest,
      featureInLatestRevision,
    });

    const editId = this.ids.next();
    const result: OpResult = { clientOpId: op.clientOpId, outcome: 'applied', updateId: editId };
    const label = 'label' in payload ? payload.label : null;
    await tx.insertOperation({
      clientOpId: op.clientOpId,
      projectId,
      userId: input.userId,
      deviceId: input.deviceId,
      kind: op.kind,
      payloadSha256: hash,
      result,
      receivedAt,
    });
    const { lengthM } = await tx.insertAsBuiltEdit({
      id: editId,
      projectId,
      clientOpId: op.clientOpId,
      featureId: payload.featureId,
      kind: payload.kind,
      featureType,
      designRevisionId: payload.designRevisionId,
      baseVersion,
      geometry,
      srid: revision.crsEpsg,
      label,
      note: payload.note,
      userId: input.userId,
      deviceId: input.deviceId,
      capturedAt,
      receivedAt,
      gps: payload.gps ? { ...payload.gps, at: new Date(payload.gps.at) } : null,
      flags,
      added,
      convertTo: payload.kind === 'convert' ? payload.to : null,
      changes: payload.kind === 'change' ? payload.changes : null,
    });
    await tx.appendEvent({
      projectId,
      entity: EVENT_ENTITIES.asBuiltEdit,
      entityId: editId,
      type: EVENT_TYPES.asBuiltEditRecorded,
      actorId: input.userId,
      payload: {
        clientOpId: op.clientOpId,
        deviceId: input.deviceId,
        featureId: payload.featureId,
        kind: payload.kind,
        baseVersion,
        geometry,
        label,
        lengthM,
        flags,
        ...(added === null ? {} : { layer: added.layer, code: added.code }),
        ...(payload.kind === 'convert' ? { convertTo: payload.to } : {}),
        ...(payload.kind === 'change' ? { changes: payload.changes } : {}),
      },
    });
    return result;
  }

  /** ADR-097: what the drawing would have read on the new element, by its layer and its place. */
  private async newElement(
    tx: ExecutionTx,
    projectId: string,
    srid: number,
    type: AsBuiltEdit['featureType'],
    payload: Extract<RecordAsBuiltEditOp['payload'], { kind: 'add_route' | 'add_symbol' }>,
  ): Promise<{ layer: string | null; code: string | null; attrs: Record<string, unknown> }> {
    const place = await tx.newElementPlace(
      projectId,
      payload.designRevisionId,
      srid,
      payload.geometry,
    );
    const layer = payload.layer === null ? null : layerOf(place.layers, payload.layer, type);
    // A phone built before ADR-097 sends no layer: the element is kept, without one.
    if (payload.layer !== null && layer === null) throw new Rejection('LAYER_NOT_FOUND');
    const data = newElementData({
      type,
      label: payload.label,
      layer,
      drawing: place.drawing,
      cabinet: place.cabinet,
    });
    // A name the database cannot keep would fail again on every resend.
    if ((data.code?.length ?? 0) > NEW_ELEMENT_CODE_MAX) {
      throw new Rejection('GEOMETRY_INVALID', { reason: 'INVALID_DATA' });
    }
    return { layer: layer?.layer ?? null, ...data };
  }
}
