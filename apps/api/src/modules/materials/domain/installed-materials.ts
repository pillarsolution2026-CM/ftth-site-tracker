import {
  BLOWING_MAIN_GROUP,
  cableMismatch,
  detailProblem,
  drumMismatch,
  materialDetailRule,
  materialNameKey,
  missingPatchCords,
  sameQuantity,
  statusAfterDecision,
  sumQuantities,
  type LineReviewStatus,
  type MaterialConflictReason,
  type MaterialDetails,
  type MaterialKind,
  type MaterialRow,
  type MaterialSpecs,
  type PatchCordTotals,
  type ReviewUpdateMaterialsRequest,
  type SaveUpdateMaterialsRequest,
} from '@ftth/shared';
import { refuseChange } from '../../execution/domain/line-review.js';

/** What a line keeps for ever, frozen when it is recorded. */
export interface FrozenMaterial {
  name: string;
  nameKey: string;
  unit: string;
  kind: MaterialKind;
  specs: MaterialSpecs;
  main: string;
}

/** A recorded material line in force: its last version and the status from its decisions. */
export interface MaterialLine extends FrozenMaterial {
  id: string;
  quantity: string;
  details: MaterialDetails;
  status: LineReviewStatus;
  removed: boolean;
  versionNo: number;
  decisionCount: number;
  /** In a client certificate in force (part 7-C): its decision is locked. */
  inCertificate: boolean;
}

/** A work line (role `work`) of the update; `quantity` is the one in force. */
export interface WorkLine {
  quantity: string;
  status: LineReviewStatus;
  /** Works main group of its contract item (ADR-048), null when it has none. */
  main: string | null;
}

export interface Refusal {
  reason: MaterialConflictReason;
  details: Record<string, unknown>;
}

const refuse = (
  reason: MaterialConflictReason,
  details: Record<string, unknown> = {},
): Refusal => ({
  reason,
  details,
});

const EDITABLE: readonly LineReviewStatus[] = ['pending', 'returned'];

export const isEditable = (line: MaterialLine): boolean =>
  !line.removed && EDITABLE.includes(line.status);

/** Removed and rejected lines count in no check and no total. */
export const counts = (line: Pick<MaterialLine, 'removed' | 'status'>): boolean =>
  !line.removed && line.status !== 'rejected';

/** A listed material whose kind and works main group are known. */
export interface OfferedRow extends Pick<MaterialRow, 'key' | 'name' | 'unit' | 'state'> {
  state: MaterialRow['state'] & { kind: MaterialKind; main: string };
}

const isRead = (row: MaterialRow): row is MaterialRow & OfferedRow =>
  row.state.kind !== null && row.state.main !== null;

/**
 * What may be added to the update: the contract's list, limited to the works main groups of its
 * not-rejected work lines; a splitter or patch cord also needs its place.
 */
export function offeredMaterials(
  rows: readonly MaterialRow[],
  workLines: readonly WorkLine[],
  featureType: string | null,
): OfferedRow[] {
  const mains = new Set(
    workLines.flatMap((line) =>
      line.status === 'rejected' || line.main === null ? [] : [line.main],
    ),
  );
  return rows
    .filter(isRead)
    .filter(
      ({ state }) => mains.has(state.main) && (state.place === null || state.place === featureType),
    );
}

/** Quantities in force of the update's not-rejected blowing lines. */
export const blowingQuantities = (workLines: readonly WorkLine[]): string[] =>
  workLines.flatMap((line) =>
    line.status !== 'rejected' && line.main === BLOWING_MAIN_GROUP ? [line.quantity] : [],
  );

const sameOrNull = (a: string | null, b: string | null): boolean =>
  a === null || b === null ? a === b : sameQuantity(a, b);

/** Same facts whatever the form of the decimals ("3" = "3.00"). */
export function sameContent(
  a: Pick<MaterialLine, 'quantity' | 'details'>,
  b: Pick<MaterialLine, 'quantity' | 'details'>,
): boolean {
  return (
    sameQuantity(a.quantity, b.quantity) &&
    sameOrNull(a.details.drumStart, b.details.drumStart) &&
    sameOrNull(a.details.drumEnd, b.details.drumEnd) &&
    a.details.bundleNo === b.details.bundleNo &&
    a.details.tubeColour === b.details.tubeColour &&
    a.details.address === b.details.address
  );
}

export interface AddedMaterial extends FrozenMaterial {
  quantity: string;
  details: MaterialDetails;
}
export interface ChangedMaterial {
  line: MaterialLine;
  quantity: string;
  details: MaterialDetails;
}
export interface SavePlan {
  added: AddedMaterial[];
  changed: ChangedMaterial[];
  removed: MaterialLine[];
}

export const isEmptyPlan = (plan: SavePlan): boolean =>
  plan.added.length + plan.changed.length + plan.removed.length === 0;

/**
 * Full replacement of the editable lines. An unchanged pending line gets no version; a returned
 * line sent back always does; an editable line left out is removed. An existing line keeps what it
 * was recorded with (the sent name is ignored).
 */
export function planSave(
  lines: readonly MaterialLine[],
  sent: SaveUpdateMaterialsRequest['lines'],
  offered: readonly OfferedRow[],
  hasCabinet: boolean,
): { plan: SavePlan } | { refusal: Refusal } {
  const editable = new Map(lines.filter(isEditable).map((line) => [line.id, line]));
  const offeredByKey = new Map(offered.map((row) => [row.key, row]));
  const plan: SavePlan = { added: [], changed: [], removed: [] };
  const kept = new Set<string>();
  for (const [index, input] of sent.entries()) {
    let kind: MaterialKind;
    let apply: (() => void) | null = null;
    const { quantity, details } = input;
    if (input.id === null) {
      const row = offeredByKey.get(materialNameKey(input.name));
      if (row === undefined) {
        return { refusal: refuse('MATERIAL_NOT_OFFERED', { index, name: input.name }) };
      }
      kind = row.state.kind;
      const frozen: FrozenMaterial = {
        name: row.name,
        nameKey: row.key,
        unit: row.unit,
        kind,
        specs: row.state.specs,
        main: row.state.main,
      };
      apply = () => plan.added.push({ ...frozen, quantity, details });
    } else {
      const line = editable.get(input.id);
      if (line === undefined) return { refusal: refuse('LINE_LOCKED', { index, id: input.id }) };
      kept.add(line.id);
      kind = line.kind;
      if (line.status === 'returned' || !sameContent(line, input)) {
        apply = () => plan.changed.push({ line, quantity, details });
      }
    }
    if (apply === null) continue;
    const problem = detailProblem(materialDetailRule(kind, hasCabinet), details);
    if (problem !== null) return { refusal: refuse('DETAIL_INVALID', { index, ...problem }) };
    const drum = drumMismatch({ kind, quantity, details });
    if (drum !== null) {
      return { refusal: refuse('DRUM_MISMATCH', { index, drumLength: drum, quantity }) };
    }
    apply();
  }
  plan.removed = [...editable.values()].filter((line) => !kept.has(line.id));
  return { plan };
}

type Counted = Pick<MaterialLine, 'kind' | 'quantity' | 'details'>;

/** The lines that count once the save is applied (approved ones included). */
export function countedAfterSave(lines: readonly MaterialLine[], plan: SavePlan): Counted[] {
  const replaced = new Set([
    ...plan.changed.map((c) => c.line.id),
    ...plan.removed.map((l) => l.id),
  ]);
  return [
    ...lines.filter((line) => counts(line) && !replaced.has(line.id)),
    ...plan.changed.map(({ line, quantity, details }) => ({ kind: line.kind, quantity, details })),
    ...plan.added,
  ];
}

export function cableProblem(
  counted: readonly Counted[],
  workLines: readonly WorkLine[],
): Refusal | null {
  const mismatch = cableMismatch(counted, blowingQuantities(workLines));
  return mismatch === null ? null : refuse('CABLE_MISMATCH', { ...mismatch });
}

/**
 * The save must leave the blown cable right when it can: it touches a blown cable, or one is still
 * editable. A cable QC approved cannot be edited, so a blowing line corrected after that never
 * blocks recording other materials (the warning stays, and QC returns the cable).
 */
export function saveOwesCableCheck(lines: readonly MaterialLine[], plan: SavePlan): boolean {
  return (
    plan.added.some((line) => line.kind === 'abf') ||
    lines.some((line) => line.kind === 'abf' && isEditable(line))
  );
}

/** The cabinet's totals over its other updates plus the given lines of this one. */
export function addToTotals(
  others: PatchCordTotals,
  counted: readonly Pick<MaterialLine, 'kind' | 'quantity'>[],
): PatchCordTotals {
  const of = (kind: MaterialKind) =>
    counted.filter((line) => line.kind === kind).map((line) => line.quantity);
  return {
    splitters: sumQuantities([others.splitters, ...of('cabinet_splitter')]),
    boxes: others.boxes,
    recorded: sumQuantities([others.recorded, ...of('patch_cord')]),
  };
}

/**
 * Refuses a save that touches patch cords and leaves the cabinet below its minimum. Every quantity
 * is > 0, so nothing recorded = no patch cord line left on the cabinet: accepted, the cabinet shows
 * the warning.
 */
export function patchCordProblem(plan: SavePlan, after: PatchCordTotals): Refusal | null {
  const touched = [...plan.added, ...plan.removed, ...plan.changed.map((c) => c.line)].some(
    (line) => line.kind === 'patch_cord',
  );
  if (!touched || sameQuantity(after.recorded, '0')) return null;
  const { minimum, missing } = missingPatchCords(after);
  return sameQuantity(missing, '0')
    ? null
    : refuse('PATCH_CORDS_BELOW_MIN', { minimum, recorded: after.recorded });
}

export interface MaterialDecision {
  line: MaterialLine;
  decision: ReviewUpdateMaterialsRequest['decisions'][number]['decision'];
  reason: string | null;
}

/** The decisions on the update's lines, or why they are refused (all or nothing). */
export function planReview(
  lines: readonly MaterialLine[],
  decisions: ReviewUpdateMaterialsRequest['decisions'],
  workLines: readonly WorkLine[],
): { decisions: MaterialDecision[] } | { refusal: Refusal } {
  const present = new Map(lines.filter((line) => !line.removed).map((line) => [line.id, line]));
  const planned: MaterialDecision[] = [];
  for (const [index, { id, decision, reason }] of decisions.entries()) {
    const line = present.get(id);
    if (line === undefined) return { refusal: refuse('LINE_LOCKED', { index, id }) };
    if (line.inCertificate) return { refusal: refuse('LINE_IN_CERTIFICATE', { index, id }) };
    const problem = refuseChange(line.status, { decision, reason });
    if (problem !== null) return { refusal: refuse(problem, { index, id }) };
    const drum = decision === 'approve' ? drumMismatch(line) : null;
    if (drum !== null) {
      return {
        refusal: refuse('DRUM_MISMATCH', { index, drumLength: drum, quantity: line.quantity }),
      };
    }
    planned.push({ line, decision, reason });
  }
  if (planned.some(({ line, decision }) => decision === 'approve' && line.kind === 'abf')) {
    const after = new Map(planned.map((p) => [p.line.id, statusAfterDecision(p.decision)]));
    const counted = lines.filter((line) =>
      counts({ removed: line.removed, status: after.get(line.id) ?? line.status }),
    );
    const refusal = cableProblem(counted, workLines);
    if (refusal !== null) return { refusal };
  }
  return { decisions: planned };
}
