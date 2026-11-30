import {
  EVENT_ENTITIES,
  EVENT_TYPES,
  missingPatchCords,
  sameQuantity,
  sumQuantities,
  type CabinetMaterialWarningsResponse,
  type MaterialConflictReason,
  type MaterialDetails,
  type ReviewUpdateMaterialsRequest,
  type SaveUpdateMaterialsRequest,
  type UpdateMaterialsResponse,
} from '@ftth/shared';
import { AppError } from '../../../common/app-error.js';
import type { Clock, IdGenerator } from '../../../common/clock.js';
import type { ExecutionScope } from '../../execution/application/ports.js';
import {
  addToTotals,
  blowingQuantities,
  cableProblem,
  countedAfterSave,
  counts,
  isEmptyPlan,
  offeredMaterials,
  patchCordProblem,
  planReview,
  planSave,
  saveOwesCableCheck,
  type OfferedRow,
  type Refusal,
  type SavePlan,
  type WorkLine,
} from '../domain/installed-materials.js';
import type {
  CabinetRef,
  InstalledMaterialsTx,
  InstalledMaterialsUnitOfWork,
  MaterialRecord,
  MaterialsCaller,
  UpdateFacts,
} from './installed-materials.ports.js';

const MESSAGES: Record<MaterialConflictReason, string> = {
  MATERIALS_CHANGED: 'The materials were saved or decided since you read them; reload them',
  NOT_OWN_UPDATE: 'Only the supervisor who recorded the update saves its materials',
  LINE_LOCKED: 'The material line cannot be changed',
  MATERIAL_NOT_OFFERED: 'The material is not offered for this update',
  DETAIL_INVALID: 'A detail is missing or does not belong to the material',
  DRUM_MISMATCH: 'The drum difference is not the quantity',
  CABLE_MISMATCH: 'The blown cable is not equal to the blowing works',
  PATCH_CORDS_BELOW_MIN: 'The patch cords are below the minimum of the cabinet',
  REASON_REQUIRED: 'A reason is required',
  SAME_DECISION: 'The line already has this decision',
  LINE_IN_CERTIFICATE: 'The line is in a client certificate; its decision is locked',
};

const conflict = ({ reason, details }: Refusal): AppError =>
  new AppError('CONFLICT', MESSAGES[reason], { reason, ...details });

const notFound = () => new AppError('NOT_FOUND', 'Update not found');

const inReach = (scope: ExecutionScope | null, siteId: string | null): boolean =>
  scope !== null &&
  (scope.kind === 'project' || (siteId !== null && scope.siteIds.includes(siteId)));

const canEdit = (update: UpdateFacts, caller: MaterialsCaller): boolean =>
  update.recordedBy === caller.userId && inReach(caller.write, update.siteId);

const cabinetOf = (update: UpdateFacts): CabinetRef | null =>
  update.siteId === null || update.cabinetKey === null
    ? null
    : { siteId: update.siteId, key: update.cabinetKey };

async function offeredFor(
  tx: InstalledMaterialsTx,
  update: UpdateFacts,
  workLines: readonly WorkLine[],
): Promise<OfferedRow[]> {
  if (update.contractId === null) return [];
  return offeredMaterials(await tx.listOf(update.contractId), workLines, update.featureType);
}

/** The state of an update's materials, read in the given transaction. */
async function readUpdateMaterials(
  tx: InstalledMaterialsTx,
  projectId: string,
  update: UpdateFacts,
  caller: MaterialsCaller,
): Promise<UpdateMaterialsResponse> {
  const version = await tx.versionOf(update.id);
  const records = await tx.materials(update.id);
  const workLines = await tx.workLines(update);
  const editable = canEdit(update, caller);
  const offered = editable ? await offeredFor(tx, update, workLines) : [];
  const cabinet = cabinetOf(update);
  const totals =
    cabinet === null ? null : await tx.cabinetTotals(projectId, update.contractId, cabinet, null);
  const lines = records.map((record) => record.line);
  const cable = cableProblem(lines.filter(counts), workLines);
  return {
    updateId: update.id,
    version,
    canEdit: editable,
    canReview: inReach(caller.review, update.siteId),
    hasCabinet: update.cabinetKey !== null,
    offered: offered.map(({ name, unit, state }) => ({ name, unit, state })),
    lines: records.filter((record) => !record.line.removed).map((record) => record.view),
    blowingQuantity: sumQuantities(blowingQuantities(workLines)),
    cableMismatch:
      cable === null
        ? null
        : { materials: String(cable.details.materials), works: String(cable.details.works) },
    patchCords:
      totals === null ? null : { ...missingPatchCords(totals), recorded: totals.recorded },
  };
}

interface UpdateInput {
  projectId: string;
  updateId: string;
  caller: MaterialsCaller;
}

export class GetUpdateMaterialsUseCase {
  constructor(private readonly uow: InstalledMaterialsUnitOfWork) {}

  execute({ projectId, updateId, caller }: UpdateInput): Promise<UpdateMaterialsResponse> {
    return this.uow.read(async (tx) => {
      const update = await tx.findUpdate(projectId, updateId, caller.reach, false);
      if (!update) throw notFound();
      return readUpdateMaterials(tx, projectId, update, caller);
    });
  }
}

/** What both writes start with: the project lock, the update in reach, the optimistic lock. */
async function lockForWrite(
  tx: InstalledMaterialsTx,
  { projectId, updateId, caller }: UpdateInput,
  expectedVersion: number,
  check: (update: UpdateFacts) => void = () => undefined,
): Promise<UpdateFacts> {
  await tx.lockProject(projectId);
  const update = await tx.findUpdate(projectId, updateId, caller.reach, true);
  if (!update) throw notFound();
  check(update);
  const version = await tx.versionOf(updateId);
  if (version !== expectedVersion) {
    throw conflict({ reason: 'MATERIALS_CHANGED', details: { currentVersion: version } });
  }
  return update;
}

/**
 * The supervisor records materials on an update he recorded: the lines he may edit become exactly
 * what he sends, all or nothing (ADR-065 part 7-B).
 */
export class SaveUpdateMaterialsUseCase {
  constructor(
    private readonly uow: InstalledMaterialsUnitOfWork,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  execute(
    input: UpdateInput & { request: SaveUpdateMaterialsRequest },
  ): Promise<UpdateMaterialsResponse> {
    const { projectId, caller, request } = input;
    return this.uow.run(async (tx) => {
      const update = await lockForWrite(tx, input, request.expectedVersion, (facts) => {
        if (facts.recordedBy !== caller.userId) {
          throw conflict({ reason: 'NOT_OWN_UPDATE', details: {} });
        }
      });
      const lines = (await tx.materials(update.id)).map((record: MaterialRecord) => record.line);
      const workLines = await tx.workLines(update);
      const planned = planSave(
        lines,
        request.lines,
        await offeredFor(tx, update, workLines),
        update.cabinetKey !== null,
      );
      if ('refusal' in planned) throw conflict(planned.refusal);
      const { plan } = planned;
      const counted = countedAfterSave(lines, plan);
      const cable = saveOwesCableCheck(lines, plan) ? cableProblem(counted, workLines) : null;
      if (cable !== null) throw conflict(cable);
      const cabinet = cabinetOf(update);
      if (cabinet !== null) {
        const others = await tx.cabinetTotals(projectId, update.contractId, cabinet, update.id);
        const cords = patchCordProblem(plan, addToTotals(others, counted));
        if (cords !== null) throw conflict(cords);
      }
      if (!isEmptyPlan(plan)) await this.write(tx, projectId, update.id, caller.userId, plan);
      return readUpdateMaterials(tx, projectId, update, caller);
    });
  }

  private async write(
    tx: InstalledMaterialsTx,
    projectId: string,
    updateId: string,
    userId: string,
    plan: SavePlan,
  ): Promise<void> {
    const saveNo = await tx.nextSaveNo(updateId);
    await tx.insertSave({ projectId, updateId, saveNo, userId, at: this.clock.now() });
    const fact = (id: string, name: string, quantity: string, details: MaterialDetails) => ({
      id,
      name,
      quantity,
      details,
    });
    const added = [];
    for (const { quantity, details, ...material } of plan.added) {
      const id = this.ids.next();
      await tx.insertMaterial({ id, projectId, updateId, material });
      await tx.insertVersion({
        materialId: id,
        updateId,
        saveNo,
        versionNo: 1,
        decisionCount: 0,
        removed: false,
        quantity,
        details,
      });
      added.push(fact(id, material.name, quantity, details));
    }
    const next = [
      ...plan.changed.map((change) => ({ ...change, removed: false })),
      ...plan.removed.map((line) => ({
        line,
        quantity: line.quantity,
        details: line.details,
        removed: true,
      })),
    ];
    for (const { line, quantity, details, removed } of next) {
      await tx.insertVersion({
        materialId: line.id,
        updateId,
        saveNo,
        versionNo: line.versionNo + 1,
        decisionCount: line.decisionCount,
        removed,
        quantity,
        details,
      });
    }
    await tx.appendEvent({
      projectId,
      entity: EVENT_ENTITIES.executionUpdate,
      entityId: updateId,
      type: EVENT_TYPES.updateMaterialsSaved,
      actorId: userId,
      payload: {
        updateId,
        saveNo,
        added,
        changed: plan.changed.map((c) => fact(c.line.id, c.line.name, c.quantity, c.details)),
        removed: plan.removed.map((l) => fact(l.id, l.name, l.quantity, l.details)),
      },
    });
  }
}

/** QC / PM / admin decides on the material lines of one update, all or nothing. */
export class ReviewUpdateMaterialsUseCase {
  constructor(
    private readonly uow: InstalledMaterialsUnitOfWork,
    private readonly clock: Clock,
  ) {}

  execute(
    input: UpdateInput & { request: ReviewUpdateMaterialsRequest },
  ): Promise<UpdateMaterialsResponse> {
    const { projectId, caller, request } = input;
    return this.uow.run(async (tx) => {
      const update = await lockForWrite(tx, input, request.expectedVersion);
      const lines = (await tx.materials(update.id)).map((record) => record.line);
      const planned = planReview(lines, request.decisions, await tx.workLines(update));
      if ('refusal' in planned) throw conflict(planned.refusal);
      const at = this.clock.now();
      for (const decision of planned.decisions) {
        const { line } = decision;
        await tx.insertDecision({ ...decision, userId: caller.userId, at });
        await tx.appendEvent({
          projectId,
          entity: EVENT_ENTITIES.updateMaterial,
          entityId: line.id,
          type: EVENT_TYPES.updateMaterialDecided,
          actorId: caller.userId,
          payload: {
            updateId: update.id,
            materialId: line.id,
            decisionNo: line.decisionCount + 1,
            versionNo: line.versionNo,
            decision: decision.decision,
            reason: decision.reason,
            previousStatus: line.status,
            quantity: line.quantity,
          },
        });
      }
      return readUpdateMaterials(tx, projectId, update, caller);
    });
  }
}

/** The cabinets of the caller's sites that are short of patch cords. */
export class ListCabinetMaterialWarningsUseCase {
  constructor(private readonly uow: InstalledMaterialsUnitOfWork) {}

  execute(input: {
    projectId: string;
    scope: ExecutionScope;
  }): Promise<CabinetMaterialWarningsResponse> {
    return this.uow.read(async (tx) => {
      const all = await tx.allCabinetTotals(input.projectId, input.scope);
      return {
        cabinets: all.flatMap(({ siteId, siteName, cabinetName, ...totals }) => {
          const { minimum, missing } = missingPatchCords(totals);
          if (sameQuantity(missing, '0')) return [];
          return [{ siteId, siteName, cabinetName, minimum, recorded: totals.recorded, missing }];
        }),
      };
    });
  }
}
