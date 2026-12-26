import {
  cableMismatch,
  drumMismatch,
  lineMaterialsProblem,
  materialNameKey,
  missingPatchCords,
  offeredForLine,
  offersBox,
  sameQuantity,
  type CoreRange,
  type CorrectedMaterials,
  type LineMaterialRefusal,
  type MaterialDetails,
  type MaterialKind,
  type MaterialRow,
  type MaterialSpecs,
  type MaterialState,
  type PatchCordTotals,
  type RecordedMaterial,
  type UpdateLineRef,
} from '@ftth/shared';

/** The materials of a works line (ADR-066). Pure. */

/** What a material keeps for ever, frozen when it is recorded. */
export interface FrozenMaterial {
  name: string;
  nameKey: string;
  unit: string;
  kind: MaterialKind;
  specs: MaterialSpecs;
  main: string;
}

/** A material about to be recorded, frozen from the row it was offered as. */
export interface NewMaterial extends FrozenMaterial {
  quantity: string;
  details: MaterialDetails;
}
export interface SavedMaterial extends NewMaterial {
  id: string;
  lineNo: number;
}

/** A recorded material in force: its last version. */
export interface LineMaterial extends UpdateLineRef {
  id: string;
  name: string;
  kind: MaterialKind;
  quantity: string;
  details: MaterialDetails;
  versionNo: number;
}

/** What the rules read of a works line; `quantity` is the one the materials must fit. */
export interface CheckedLine {
  main: string | null;
  featureType: string | null;
  planning: boolean;
  hasCabinet: boolean;
  quantity: string;
  /**
   * ADR-084: the works line installs a box (`installsBox`: a BOX line on a box, given whole or its
   * part «تركيب البوكس»); it then needs a box material when one is offered under it.
   */
  boxInstall: boolean;
  /** ADR-095: the capacity the line names (`coreRangeOfLine`); absent or null = none. */
  cores?: CoreRange | null;
}

/** What is offered under a line; nothing on a «التخطيط» update; a cable inside its capacity. */
export function offeredUnder<T extends { state: MaterialState }>(
  list: readonly T[],
  line: Pick<CheckedLine, 'main' | 'featureType' | 'planning' | 'cores'>,
): T[] {
  return line.planning ? [] : offeredForLine(list, line.main, line.featureType, line.cores ?? null);
}

type OfferedByKey = ReadonlyMap<string, FrozenMaterial>;

function offeredByKey(rows: readonly MaterialRow[]): OfferedByKey {
  const result = new Map<string, FrozenMaterial>();
  for (const { key, name, unit, state } of rows) {
    if (state.kind === null || state.main === null) continue;
    const { kind, specs, main } = state;
    result.set(key, { name, nameKey: key, unit, kind, specs, main });
  }
  return result;
}

/** What is offered under the line, by name key, and the line as the shared check takes it. */
function offeredFor(list: readonly MaterialRow[], line: CheckedLine) {
  const rows = offeredUnder(list, line);
  return {
    offered: offeredByKey(rows),
    checked: { ...line, needsBox: line.boxInstall && offersBox(rows) },
  };
}

const freeze = (offered: OfferedByKey, material: RecordedMaterial): NewMaterial[] => {
  const row = offered.get(materialNameKey(material.name));
  return row ? [{ ...row, quantity: material.quantity, details: material.details }] : [];
};

/** The materials recorded with a new line, or why they are refused. */
export function planRecording(
  line: CheckedLine,
  sent: readonly RecordedMaterial[],
  list: readonly MaterialRow[],
): { added: NewMaterial[] } | { refusal: LineMaterialRefusal } {
  const { offered, checked } = offeredFor(list, line);
  const refusal = lineMaterialsProblem(
    checked,
    sent,
    (material) => offered.get(materialNameKey(material.name))?.kind ?? null,
  );
  return refusal ? { refusal } : { added: sent.flatMap((material) => freeze(offered, material)) };
}

const sameOrNull = (a: string | null, b: string | null): boolean =>
  a === null || b === null ? a === b : sameQuantity(a, b);

type Content = Pick<LineMaterial, 'quantity' | 'details'>;

/** Same facts whatever the form of the decimals ("3" = "3.00"). */
export function sameContent(a: Content, b: Content): boolean {
  return (
    sameQuantity(a.quantity, b.quantity) &&
    sameOrNull(a.details.drumStart, b.details.drumStart) &&
    sameOrNull(a.details.drumEnd, b.details.drumEnd) &&
    a.details.bundleNo === b.details.bundleNo &&
    a.details.tubeColour === b.details.tubeColour &&
    a.details.address === b.details.address
  );
}

/** A new version of a recorded material. */
export interface ChangedMaterial {
  material: LineMaterial;
  quantity: string;
  details: MaterialDetails;
}
export interface CorrectionPlan {
  added: NewMaterial[];
  changed: ChangedMaterial[];
  removed: LineMaterial[];
}

export const isEmptyPlan = (plan: CorrectionPlan): boolean =>
  plan.added.length + plan.changed.length + plan.removed.length === 0;

/** The plan adds, changes or removes a patch cord. */
export const touchesPatchCords = (plan: CorrectionPlan): boolean =>
  [...plan.added, ...plan.removed, ...plan.changed.map((c) => c.material)].some(
    (material) => material.kind === 'patch_cord',
  );

/**
 * Full replacement of a returned line's materials. A recorded one keeps what it was recorded with
 * (the sent name is ignored); unchanged = no version; left out = removed. `unknownId`: not a
 * material of this line in force.
 */
export function planCorrection(
  line: CheckedLine,
  current: readonly LineMaterial[],
  sent: CorrectedMaterials,
  list: readonly MaterialRow[],
): { plan: CorrectionPlan } | { refusal: LineMaterialRefusal } | { unknownId: string } {
  const recorded = new Map(current.map((material) => [material.id, material]));
  for (const { id } of sent) {
    if (id !== null && !recorded.has(id)) return { unknownId: id };
  }
  const { offered, checked } = offeredFor(list, line);
  const refusal = lineMaterialsProblem(checked, sent, ({ id, name }) =>
    id === null
      ? (offered.get(materialNameKey(name))?.kind ?? null)
      : (recorded.get(id)?.kind ?? null),
  );
  if (refusal) return { refusal };
  const plan: CorrectionPlan = { added: [], changed: [], removed: [] };
  for (const sentMaterial of sent) {
    const { id, quantity, details } = sentMaterial;
    const material = id === null ? undefined : recorded.get(id);
    if (material === undefined) plan.added.push(...freeze(offered, sentMaterial));
    else if (!sameContent(material, sentMaterial)) {
      plan.changed.push({ material, quantity, details });
    }
  }
  const kept = new Set(sent.map(({ id }) => id));
  plan.removed = current.filter((material) => !kept.has(material.id));
  return { plan };
}

/**
 * ADR-084: a correction that keeps the recorded materials (`sent: null`) of a line that installs a
 * box, with no box material among them, while one is offered: refused as on recording.
 */
export function keptWithoutBox(
  line: CheckedLine,
  current: readonly Pick<LineMaterial, 'kind'>[],
  list: readonly MaterialRow[],
): LineMaterialRefusal | null {
  if (!line.boxInstall || !offersBox(offeredUnder(list, line))) return null;
  return current.some((material) => material.kind === 'box')
    ? null
    : { problem: 'BOX_MATERIAL_REQUIRED', details: {} };
}

/** Why the materials in force do not fit the quantity of their line (DRUM / CABLE), or null. */
export function inForceProblem(
  line: { main: string | null; quantity: string },
  materials: readonly Pick<LineMaterial, 'kind' | 'quantity' | 'details'>[],
): LineMaterialRefusal | null {
  for (const [index, material] of materials.entries()) {
    const drum = drumMismatch(material);
    if (drum !== null) {
      return {
        problem: 'DRUM_MISMATCH',
        details: { index: String(index), drumLength: drum, quantity: material.quantity },
      };
    }
  }
  const cable = cableMismatch(line, materials);
  return cable === null ? null : { problem: 'CABLE_MISMATCH', details: { ...cable } };
}

/**
 * The cabinet after a write that touches patch cords. Every quantity is > 0, so nothing recorded =
 * no patch cord left on the cabinet: accepted, the cabinet shows the warning.
 */
export function patchCordRefusal(after: PatchCordTotals): LineMaterialRefusal | null {
  if (sameQuantity(after.recorded, '0')) return null;
  const { minimum, missing } = missingPatchCords(after);
  return sameQuantity(missing, '0')
    ? null
    : { problem: 'PATCH_CORDS_BELOW_MIN', details: { minimum, recorded: after.recorded } };
}
