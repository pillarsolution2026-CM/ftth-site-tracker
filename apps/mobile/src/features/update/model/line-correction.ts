import {
  CorrectLineOpSchema,
  DECIMAL4_PATTERN,
  LineDimensionsSchema,
  buildMaterials,
  draftsOfMaterials,
  draftsOfOdfPorts,
  hasDraftProblems,
  lineProblemOf,
  needsBoxMaterial,
  normalizeDecimalInput,
  coreRangeOfLine,
  offeredForLine,
  performerScopeOf,
  readOdfPortDrafts,
  recordsOdfPorts,
  volumeOf,
  type CatalogItem,
  type CorrectLineOp,
  type ExecutionUpdate,
  type LineDimensions,
  type LinePart,
  type MaterialDraft,
  type MaterialFailure,
  type OdfPortDraft,
  type OfferedMaterial,
  type OfflineBundle,
  type UpdateLineReview,
} from '@ftth/shared';
import type { OutboxEntry } from '@ftth/sync';

/**
 * ADR-071 (mobile M2): the supervisor answers a returned line from the phone, offline, with the
 * same rules as the web (`PUT …/lines/:lineNo/correction`): the right quantity (or L × W × D of a
 * digging line), an optional note, and the line's materials as they should be. The phone sends an
 * `execution_line.correct` op through the outbox; the server is idempotent on its `clientOpId`.
 */

type Line = ExecutionUpdate['lines'][number];

/** A line of a pulled update with its review (a server older than ADR-071 sends none). */
export interface ReviewedLine {
  line: Line;
  review: UpdateLineReview;
}

export const reviewedLines = (update: ExecutionUpdate): ReviewedLine[] =>
  update.lines.flatMap((line) => (line.review ? [{ line, review: line.review }] : []));

/**
 * The correction of THIS return of the line saved on the phone (`decisionCount` = the return it
 * answers), unless the server refused it; null when there is none. An older correction of an
 * earlier return of the same line does not count.
 */
export function correctionOf(
  entries: readonly OutboxEntry[],
  updateId: string,
  { lineNo, decisionCount }: Pick<UpdateLineReview, 'lineNo' | 'decisionCount'>,
): OutboxEntry | null {
  return (
    entries.find(
      (entry) =>
        entry.op.kind === 'execution_line.correct' &&
        entry.state !== 'rejected' &&
        entry.op.payload.updateId.toLowerCase() === updateId.toLowerCase() &&
        entry.op.payload.lineNo === lineNo &&
        entry.op.payload.expectedDecisionCount === decisionCount,
    ) ?? null
  );
}

/**
 * The supervisor may correct this line now: it is returned, he recorded it, and no correction of
 * this return is already saved on the phone.
 */
export function canCorrect(
  update: ExecutionUpdate,
  { review }: ReviewedLine,
  userId: string,
  entries: readonly OutboxEntry[],
): boolean {
  return (
    review.status === 'returned' &&
    update.userId.toLowerCase() === userId.toLowerCase() &&
    correctionOf(entries, update.id, review) === null
  );
}

// ---------- the draft ----------

export interface DimensionTexts {
  lengthM: string;
  widthM: string;
  depthM: string;
}

export interface CorrectionDraft {
  updateId: string;
  lineNo: number;
  /** The decision count of the return being answered (`expectedDecisionCount`). */
  decisionCount: number;
  /** Typed quantity; ignored on a dimensioned line (the quantity is the volume). */
  quantity: string;
  /** Null: the line takes no dimensions. */
  dimensions: DimensionTexts | null;
  note: string;
  materials: MaterialDraft[];
  /** False when the server sent no materials (older server): the correction keeps them. */
  materialsKnown: boolean;
  /** ADR-085: the box's ports in the cabinet as typed (a line that records them). */
  odfPorts: OdfPortDraft[];
  /** ADR-097: the executed part of a route's line as it should be (the one in force at first). */
  part: LinePart | null;
  /** The part when the correction started: only a changed part is sent (null keeps it). */
  partStart: LinePart | null;
}

export function startCorrection(
  update: ExecutionUpdate,
  { line, review }: ReviewedLine,
): CorrectionDraft {
  return {
    updateId: update.id,
    lineNo: review.lineNo,
    decisionCount: review.decisionCount,
    quantity: line.dimensions ? '' : review.quantity,
    dimensions: line.dimensions
      ? {
          lengthM: line.dimensions.lengthM,
          widthM: line.dimensions.widthM,
          depthM: line.dimensions.depthM,
        }
      : null,
    note: '',
    materials: draftsOfMaterials(review.materials),
    materialsKnown: true,
    odfPorts: draftsOfOdfPorts(review.odfPorts),
    part: review.part ?? line.part ?? null,
    partStart: review.part ?? line.part ?? null,
  };
}

/** ADR-097: a returned line of a route may have its executed part changed. */
export const correctionEditsPart = (
  update: Pick<ExecutionUpdate, 'featureType'>,
  line: Pick<Line, 'role'>,
): boolean => update.featureType === 'route' && line.role === 'work';

/** The part to send: only one the supervisor changed; null keeps the part in force. */
export const changedPart = (draft: Pick<CorrectionDraft, 'part' | 'partStart'>): LinePart | null =>
  draft.part !== null && JSON.stringify(draft.part) !== JSON.stringify(draft.partStart)
    ? draft.part
    : null;

const POSITIVE4 = (value: string): boolean =>
  DECIMAL4_PATTERN.test(value) && !/^0(\.0+)?$/.test(value);

/** The typed dimensions, or null while one is empty, malformed, zero or over 4 decimals. */
export function dimensionsOf(texts: DimensionTexts): LineDimensions | null {
  const parsed = LineDimensionsSchema.safeParse({
    lengthM: normalizeDecimalInput(texts.lengthM),
    widthM: normalizeDecimalInput(texts.widthM),
    depthM: normalizeDecimalInput(texts.depthM),
  });
  return parsed.success ? parsed.data : null;
}

/** The corrected quantity as exact text, or null while it is not valid. */
export function quantityOf(draft: Pick<CorrectionDraft, 'quantity' | 'dimensions'>): string | null {
  if (draft.dimensions) {
    const dimensions = dimensionsOf(draft.dimensions);
    if (!dimensions) return null;
    const volume = volumeOf(dimensions);
    return POSITIVE4(volume) ? volume : null;
  }
  const typed = normalizeDecimalInput(draft.quantity);
  return POSITIVE4(typed) ? typed : null;
}

/** What the line's materials may take: the contract's list of its main group and element. */
export function offeredForCorrection(
  bundle: Pick<OfflineBundle, 'materials'>,
  item: Pick<CatalogItem, 'group' | 'description'> | undefined,
  update: Pick<ExecutionUpdate, 'featureType' | 'workType'>,
): OfferedMaterial[] {
  if (update.featureType === null || update.workType === 'planning') return [];
  return offeredForLine(
    bundle.materials ?? [],
    item?.group?.main ?? null,
    update.featureType,
    item ? coreRangeOfLine(item) : null,
  );
}

/**
 * ADR-084: the returned line installs a box (a BOX line on a box, given whole or its part «تركيب
 * البوكس») and a box material may be added (`offered`), so the correction keeps one.
 */
export function correctionNeedsBox(
  update: Pick<ExecutionUpdate, 'featureType' | 'workType'>,
  line: Pick<Line, 'role' | 'performer'>,
  item: Pick<CatalogItem, 'group' | 'contractors'> | undefined,
  offered: readonly OfferedMaterial[],
): boolean {
  if (!item || line.role !== 'work' || update.workType === 'planning') return false;
  return needsBoxMaterial(
    {
      featureType: update.featureType,
      main: item.group?.main ?? null,
      scope: performerScopeOf(line.performer, item.contractors),
    },
    offered,
  );
}

/**
 * ADR-085: the returned line records where the box lands in the cabinet (a BOX line on a box,
 * given whole or its part «لحام البوكس»), so the correction edits its ports.
 */
export function correctionRecordsPorts(
  update: Pick<ExecutionUpdate, 'featureType' | 'workType'>,
  line: Pick<Line, 'role' | 'performer'>,
  item: Pick<CatalogItem, 'group' | 'contractors'> | undefined,
): boolean {
  if (!item || line.role !== 'work' || update.workType === 'planning') return false;
  return recordsOdfPorts({
    featureType: update.featureType,
    main: item.group?.main ?? null,
    scope: performerScopeOf(line.performer, item.contractors),
  });
}

export type CorrectionProblem =
  'QUANTITY_INVALID' | 'DIMENSIONS_INVALID' | 'NOTE_TOO_LONG' | 'MATERIALS' | 'ODF_PORTS';

export const NOTE_MAX_LENGTH = 2000;

export interface CorrectionContext {
  item: Pick<CatalogItem, 'group'> | undefined;
  hasCabinet: boolean;
  /** ADR-084: the line installs a box (`correctionNeedsBox`). */
  needsBox: boolean;
  /** ADR-085: the line records the box's ports (`correctionRecordsPorts`); absent = no. */
  recordsPorts?: boolean;
  /** ADR-097: the line is a route's works line, so its part may change (`correctionEditsPart`). */
  editsPart?: boolean;
}

/** The shared check the server runs on the materials against the corrected quantity. */
export function correctionMaterialsFailure(
  draft: CorrectionDraft,
  ctx: CorrectionContext,
): MaterialFailure | null {
  if (draft.materials.length === 0 && !ctx.needsBox) return null;
  return lineProblemOf(
    { main: ctx.item?.group?.main ?? null, quantity: quantityOf(draft), needsBox: ctx.needsBox },
    draft.materials,
    ctx.hasCabinet,
  );
}

/** What blocks saving the correction. */
export function correctionProblems(
  draft: CorrectionDraft,
  ctx: CorrectionContext,
): CorrectionProblem[] {
  const problems: CorrectionProblem[] = [];
  if (quantityOf(draft) === null) {
    problems.push(draft.dimensions ? 'DIMENSIONS_INVALID' : 'QUANTITY_INVALID');
  }
  if (draft.note.trim().length > NOTE_MAX_LENGTH) problems.push('NOTE_TOO_LONG');
  if (
    hasDraftProblems(draft.materials, ctx.hasCabinet) ||
    correctionMaterialsFailure(draft, ctx) !== null
  ) {
    problems.push('MATERIALS');
  }
  if (ctx.recordsPorts === true && 'problem' in readOdfPortDrafts(draft.odfPorts)) {
    problems.push('ODF_PORTS');
  }
  return problems;
}

/** The outbox operation of a finished correction, validated with the shared contract. */
export function buildCorrectionOp(
  draft: CorrectionDraft,
  ctx: CorrectionContext,
  input: { clientOpId: string; capturedAt: string },
): CorrectLineOp {
  const quantity = quantityOf(draft);
  if (quantity === null) throw new Error('The quantity is not valid');
  const built = draft.materialsKnown ? buildMaterials(draft.materials, ctx.hasCabinet) : null;
  if (built && !built.ok) throw new Error('The materials are not valid');
  // ADR-085: sent as they should be (none = cleared) on a line that records them; else kept.
  const ports = ctx.recordsPorts === true ? readOdfPortDrafts(draft.odfPorts) : null;
  if (ports && 'problem' in ports) throw new Error('The ODF ports are not valid');
  const note = draft.note.trim();
  return CorrectLineOpSchema.parse({
    kind: 'execution_line.correct',
    clientOpId: input.clientOpId,
    capturedAt: input.capturedAt,
    payload: {
      updateId: draft.updateId,
      lineNo: draft.lineNo,
      quantity,
      dimensions: draft.dimensions ? dimensionsOf(draft.dimensions) : null,
      note: note === '' ? null : note,
      materials: built?.ok ? built.materials : null,
      odfPorts: ports ? ports.ranges : null,
      part: ctx.editsPart === true ? changedPart(draft) : null,
      expectedDecisionCount: draft.decisionCount,
    },
  });
}
