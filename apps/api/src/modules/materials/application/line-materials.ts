import {
  EVENT_ENTITIES,
  EVENT_TYPES,
  installsBox,
  type CoreRange,
  type CorrectedMaterials,
  type LineMaterialRefusal,
  type RecordedMaterial,
  type UpdateLineRef,
} from '@ftth/shared';
import type { IdGenerator } from '../../../common/clock.js';
import type { DomainEventInput } from '../../../common/event-log.port.js';
import {
  inForceProblem,
  isEmptyPlan,
  keptWithoutBox,
  patchCordRefusal,
  planCorrection,
  planRecording,
  touchesPatchCords,
  type ChangedMaterial,
  type CorrectionPlan,
  type SavedMaterial,
} from '../domain/installed-materials.js';
import type { ElementPlace, LineMaterialsStore } from './line-materials.ports.js';

/** The materials of the works lines as the execution module writes them (ADR-066). */

/** The patch cord minimum of the cabinet as its rows are now (the write included). */
async function belowMinimum(
  store: LineMaterialsStore,
  projectId: string,
  { siteId, cabinetKey }: ElementPlace,
): Promise<LineMaterialRefusal | null> {
  if (siteId === null || cabinetKey === null) return null;
  return patchCordRefusal(await store.cabinetTotals(projectId, { siteId, key: cabinetKey }));
}

const atLine = ({ problem, details }: LineMaterialRefusal, index: number): LineMaterialRefusal => ({
  problem,
  details: { ...details, line: String(index) },
});

/** A line of an operation; `index` is its place in the operation. */
export interface RecordedLine {
  index: number;
  main: string | null;
  quantity: string;
  materials: readonly RecordedMaterial[];
  /** ADR-084: a works line that installs a box (`installsBox`, from its performer's part). */
  boxInstall: boolean;
  /** ADR-095: the capacity the line names; a cable outside it is not offered. */
  cores?: CoreRange | null;
}

export interface RecordedTarget {
  projectId: string;
  revisionId: string;
  featureId: string | null;
  featureType: string | null;
  planning: boolean;
}

export interface PreparedMaterials {
  place: ElementPlace;
  saved: SavedMaterial[];
}

/** Checks the materials of an operation's lines (each against its own line); writes nothing. */
export async function prepareRecording(
  store: LineMaterialsStore,
  ids: IdGenerator,
  target: RecordedTarget,
  lines: readonly RecordedLine[],
): Promise<{ prepared: PreparedMaterials } | { refusal: LineMaterialRefusal }> {
  const { projectId, featureId, featureType, planning } = target;
  const place: ElementPlace =
    featureId === null
      ? { siteId: null, cabinetKey: null }
      : await store.placeOf(projectId, target.revisionId, featureId);
  const hasCabinet = place.cabinetKey !== null;
  const list = await store.listOf(projectId);
  const saved: SavedMaterial[] = [];
  for (const { index, main, quantity, materials, boxInstall, cores = null } of lines) {
    const line = { main, featureType, planning, hasCabinet, quantity, boxInstall, cores };
    const planned = planRecording(line, materials, list);
    if ('refusal' in planned) return { refusal: atLine(planned.refusal, index) };
    for (const material of planned.added) {
      saved.push({ ...material, id: ids.next(), lineNo: index + 1 });
    }
  }
  return { prepared: { place, saved } };
}

/**
 * Stores them after the update's own rows, then holds the patch cord minimum of the cabinet (this
 * update included). On a refusal the caller rolls its transaction back.
 */
export async function storeRecording(
  store: LineMaterialsStore,
  { place, saved }: PreparedMaterials,
  input: { projectId: string; updateId: string; userId: string; at: Date },
): Promise<LineMaterialRefusal | null> {
  await store.save({ ...input, saveNo: 1, added: saved, versions: [] });
  const cord = saved.find((material) => material.kind === 'patch_cord');
  if (cord === undefined) return null;
  const refusal = await belowMinimum(store, input.projectId, place);
  return refusal && atLine(refusal, cord.lineNo - 1);
}

/** The first line whose materials in force do not fit it (DRUM / CABLE): it is not approved. */
export async function approvalProblem(
  store: LineMaterialsStore,
  projectId: string,
  lines: readonly (UpdateLineRef & { quantity: string; workOrderItemId: string })[],
): Promise<(UpdateLineRef & { refusal: LineMaterialRefusal }) | null> {
  const materials = await store.inForce(
    projectId,
    lines.map(({ updateId, lineNo }) => ({ updateId, lineNo })),
  );
  const mains = materials.some((material) => material.kind === 'abf')
    ? await store.mainsOf(projectId, [...new Set(lines.map((line) => line.workOrderItemId))])
    : new Map<string, string>();
  for (const { updateId, lineNo, quantity, workOrderItemId } of lines) {
    const refusal = inForceProblem(
      { main: mains.get(workOrderItemId) ?? null, quantity },
      materials.filter((m) => m.updateId === updateId && m.lineNo === lineNo),
    );
    if (refusal) return { updateId, lineNo, refusal };
  }
  return null;
}

export interface PreparedCorrection {
  plan: CorrectionPlan;
  /** Where the patch cord minimum is checked after the write; null = no patch cord touched. */
  place: ElementPlace | null;
}

/**
 * Checks a correction's materials against the new quantity; `sent: null` keeps the recorded ones.
 * `unknownId`: not a material of this line in force. ADR-084: a line that installs a box keeps a
 * box material, also when nothing is recorded or sent.
 */
export async function prepareCorrection(
  store: LineMaterialsStore,
  projectId: string,
  ref: UpdateLineRef,
  quantity: string,
  sent: CorrectedMaterials | null,
): Promise<
  { refusal: LineMaterialRefusal } | { unknownId: string } | { prepared: PreparedCorrection }
> {
  const nothing = { prepared: { plan: { added: [], changed: [], removed: [] }, place: null } };
  const current = await store.inForce(projectId, [ref]);
  const context = await store.lineContext(projectId, ref);
  const boxInstall = installsBox(context);
  if (!boxInstall && current.length === 0 && (sent === null || sent.length === 0)) return nothing;
  const line = { ...context, quantity, hasCabinet: context.cabinetKey !== null, boxInstall };
  if (sent === null) {
    const refusal =
      inForceProblem({ main: context.main, quantity }, current) ??
      (boxInstall ? keptWithoutBox(line, current, await store.listOf(projectId)) : null);
    return refusal ? { refusal } : nothing;
  }
  const planned = planCorrection(line, current, sent, await store.listOf(projectId));
  if (!('plan' in planned)) return planned;
  const { plan } = planned;
  return { prepared: { plan, place: touchesPatchCords(plan) ? context : null } };
}

const facts = (versions: readonly ChangedMaterial[]) =>
  versions.map(({ material: { id, name }, quantity, details }) => ({
    id,
    name,
    quantity,
    details,
  }));

/** Writes a correction's materials with their event. On a refusal the caller rolls back. */
export async function storeCorrection(
  store: LineMaterialsStore,
  ids: IdGenerator,
  appendEvent: (event: DomainEventInput) => Promise<void>,
  { plan, place }: PreparedCorrection,
  input: UpdateLineRef & { projectId: string; userId: string; at: Date },
): Promise<LineMaterialRefusal | null> {
  if (isEmptyPlan(plan)) return null;
  const { projectId, updateId, lineNo, userId, at } = input;
  const saveNo = await store.nextSaveNo(updateId);
  const added = plan.added.map((material) => ({ ...material, id: ids.next(), lineNo }));
  const removed = plan.removed.map((material) => ({
    material,
    quantity: material.quantity,
    details: material.details,
  }));
  await store.save({
    projectId,
    updateId,
    saveNo,
    userId,
    at,
    added,
    versions: [
      ...plan.changed.map((change) => ({ ...change, removed: false })),
      ...removed.map((change) => ({ ...change, removed: true })),
    ],
  });
  const refusal = place && (await belowMinimum(store, projectId, place));
  if (refusal) return refusal;
  await appendEvent({
    projectId,
    entity: EVENT_ENTITIES.executionUpdate,
    entityId: updateId,
    type: EVENT_TYPES.updateMaterialsSaved,
    actorId: userId,
    payload: {
      updateId,
      lineNo,
      saveNo,
      added: added.map(({ id, name, quantity, details }) => ({ id, name, quantity, details })),
      changed: facts(plan.changed),
      removed: facts(removed),
    },
  });
  return null;
}
