import { createProjectCrs } from '@ftth/geo';
import {
  EXECUTION_LIMITS,
  needsBoxMaterial,
  coreRangeOfLine,
  offeredForLine,
  performerScopeOf,
  readOdfPortDrafts,
  RecordUpdateOpSchema,
  recordsOdfPorts,
  workDayOf,
  type CatalogContractor,
  type CatalogItem,
  type ClientWarning,
  type GpsFix,
  type OfferedMaterial,
  type OfflineBundle,
  type RecordUpdateOp,
} from '@ftth/shared';
import {
  buildMaterials,
  hasDraftProblems,
  lineProblemOf,
  type MaterialFailure,
} from '@/features/installed-materials/model/installed-materials-model';
import { sumDecimals } from '@/shared/lib/decimal';
import { distanceToGeometry, type MapFeature } from './map-model';
import type { OutboxEntry } from './outbox';
import { isAbove, leftOf } from './quantity';
import { resolveLine, workDateOf, type DraftLine, type RecordingDraft } from './recording-draft';
import { mainGroupOf } from './group-nav';
import { draftTakesPart, partOfLine } from './part-draft';

// ---------- quantity left of a contractor (ADR-052) ----------

/**
 * What this browser recorded since the bundle was built and the server does not count yet:
 * the entries of the outbox not applied. Per item, and per contractor line.
 */
export function unsyncedTotals(
  entries: readonly OutboxEntry[],
  since: string,
): { byItem: Record<string, string>; byContractorLine: Record<string, string> } {
  const byItem: Record<string, string> = {};
  const byContractorLine: Record<string, string> = {};
  for (const entry of entries) {
    // An applied entry is already counted by the server (the bundle read after it includes it).
    // A refused entry will never be recorded with this id: it counts for nothing.
    if (entry.applied || entry.refused || entry.op.capturedAt < since) continue;
    for (const line of entry.op.payload.lines) {
      byItem[line.workOrderItemId] = sumDecimals([
        byItem[line.workOrderItemId] ?? '0',
        line.quantity,
      ]);
      if (line.performer?.kind === 'contractor') {
        const id = line.performer.contractorLineId;
        byContractorLine[id] = sumDecimals([byContractorLine[id] ?? '0', line.quantity]);
      }
    }
  }
  return { byItem, byContractorLine };
}

export function contractorLeft(
  contractor: Pick<CatalogContractor, 'quantity' | 'recordedQuantity' | 'contractorLineId'>,
  unsyncedByContractorLine: Readonly<Record<string, string>>,
): string {
  return leftOf(
    contractor.quantity,
    contractor.recordedQuantity,
    unsyncedByContractorLine[contractor.contractorLineId] ?? '0',
  );
}

export interface ContractorOverrun {
  lineKey: string;
  itemId: string;
  contractor: CatalogContractor;
  left: string;
}

/** Contractor lines whose typed quantity is above what is left of them (saving is blocked). */
export function contractorOverruns(
  draft: Pick<RecordingDraft, 'lines'>,
  catalog: readonly CatalogItem[],
  unsyncedByContractorLine: Readonly<Record<string, string>>,
): ContractorOverrun[] {
  return draft.lines.flatMap((line): ContractorOverrun[] => {
    if (line.performer.kind !== 'contractor') return [];
    const lineId = line.performer.contractorLineId;
    const item = catalog.find((candidate) => candidate.id === line.itemId);
    const contractor = item?.contractors.find((c) => c.contractorLineId === lineId);
    // A contractor line the bundle does not know cannot be checked here; the server decides.
    if (!item || !contractor) return [];
    const { quantity } = resolveLine(line, item);
    const left = contractorLeft(contractor, unsyncedByContractorLine);
    return quantity !== null && isAbove(quantity, left)
      ? [{ lineKey: line.key, itemId: line.itemId, contractor, left }]
      : [];
  });
}

// ---------- warnings (accepted by the user before saving, never a block) ----------

export interface WarningContext {
  bundle: Pick<OfflineBundle, 'project' | 'settings' | 'catalog'>;
  feature: MapFeature | null;
  gps: GpsFix | null;
  unsyncedByItem: Readonly<Record<string, string>>;
}

export interface RecordingWarnings {
  /** Metres from the GPS fix to the element, or null without a fix / an element. */
  gpsDistanceM: number | null;
  warnings: ClientWarning[];
  overrunItemIds: string[];
}

function distanceFromFix(ctx: WarningContext): number | null {
  if (!ctx.feature || !ctx.gps) return null;
  try {
    const projected = createProjectCrs(ctx.bundle.project.crsEpsg).fromWgs84({
      lon: ctx.gps.lon,
      lat: ctx.gps.lat,
    });
    return distanceToGeometry(ctx.feature.geometry, projected);
  } catch {
    // A CRS the browser cannot convert: the server still flags a far fix.
    return null;
  }
}

export function computeWarnings(draft: RecordingDraft, ctx: WarningContext): RecordingWarnings {
  const warnings: ClientWarning[] = [];
  const gpsDistanceM = distanceFromFix(ctx);
  if (!ctx.gps) warnings.push('GPS_UNAVAILABLE');
  else if (gpsDistanceM !== null && gpsDistanceM > ctx.bundle.settings.gpsWarningDistanceM) {
    warnings.push('GPS_FAR');
  }

  const totals = new Map<string, string>();
  for (const line of draft.lines) {
    const item = ctx.bundle.catalog.find((candidate) => candidate.id === line.itemId);
    const { quantity } = resolveLine(line, item);
    if (quantity !== null) {
      totals.set(line.itemId, sumDecimals([totals.get(line.itemId) ?? '0', quantity]));
    }
  }
  const overrunItemIds: string[] = [];
  for (const [itemId, quantity] of totals) {
    const item = ctx.bundle.catalog.find((candidate) => candidate.id === itemId);
    if (!item) continue;
    const after = sumDecimals([item.recordedQuantity, ctx.unsyncedByItem[itemId] ?? '0', quantity]);
    if (isAbove(after, item.quantity)) overrunItemIds.push(itemId);
  }
  if (overrunItemIds.length > 0) warnings.push('ITEM_OVERRUN');
  return { gpsDistanceM, warnings, overrunItemIds };
}

export const acknowledge = (
  draft: RecordingDraft,
  warnings: readonly ClientWarning[],
): RecordingDraft => ({
  ...draft,
  acknowledged: [...new Set([...draft.acknowledged, ...warnings])],
});

export const allAcknowledged = (
  draft: Pick<RecordingDraft, 'acknowledged'>,
  warnings: readonly ClientWarning[],
): boolean => warnings.every((warning) => draft.acknowledged.includes(warning));

// ---------- materials of a line (ADR-066) ----------

export type LineMaterialsState =
  | { kind: 'ok' }
  /** A field is empty or wrong; the editor marks it (after a save was tried). */
  | { kind: 'fields' }
  /** The shared check the server runs (drum, cable against the blowing line, a detail). */
  | { kind: 'refused'; failure: MaterialFailure };

/** Nothing is offered under a «التخطيط» update: no element, or the activity planning. */
export const isPlanningUpdate = (draft: Pick<RecordingDraft, 'target' | 'workType'>): boolean =>
  draft.target?.kind !== 'feature' || draft.workType === 'planning';

/**
 * ADR-084: the row installs a box (a BOX line on a box, given whole or its part «تركيب البوكس»)
 * and a box material is offered under it, so it is not saved without one. `featureType` is null
 * on a «التخطيط» update.
 */
export function rowNeedsBox(
  line: Pick<DraftLine, 'performer'>,
  item: CatalogItem | undefined,
  featureType: string | null,
  materials: readonly OfferedMaterial[],
): boolean {
  if (!item || featureType === null) return false;
  const main = mainGroupOf(item);
  return needsBoxMaterial(
    { featureType, main, scope: performerScopeOf(line.performer, item.contractors) },
    offeredForLine(materials, main, featureType, coreRangeOfLine(item)),
  );
}

/**
 * ADR-085: the row records where the box lands in the cabinet (a BOX line on a box, given whole
 * or its part «لحام البوكس»). `featureType` is null on a «التخطيط» update.
 */
export function rowRecordsPorts(
  line: Pick<DraftLine, 'performer'>,
  item: CatalogItem | undefined,
  featureType: string | null,
): boolean {
  if (!item || featureType === null) return false;
  return recordsOdfPorts({
    featureType,
    main: mainGroupOf(item),
    scope: performerScopeOf(line.performer, item.contractors),
  });
}

export function materialsStateOf(
  line: DraftLine,
  item: CatalogItem | undefined,
  quantity: string | null,
  hasCabinet: boolean,
  needsBox = false,
): LineMaterialsState {
  if (line.materials.length === 0 && !needsBox) return { kind: 'ok' };
  if (hasDraftProblems(line.materials, hasCabinet)) return { kind: 'fields' };
  const failure = lineProblemOf(
    { main: mainGroupOf(item), quantity, needsBox },
    line.materials,
    hasCabinet,
  );
  return failure ? { kind: 'refused', failure } : { kind: 'ok' };
}

// ---------- what blocks saving ----------

export const PROBLEM_CODES = [
  'NO_TARGET',
  'NO_ACTIVITY',
  'NO_LINES',
  'QUANTITY_INVALID',
  'DIMENSIONS_INVALID',
  'CONTRACTOR_QUANTITY_EXCEEDED',
  'MATERIALS',
  /** ADR-085: a row of the box's ports is incomplete or wrong. */
  'ODF_PORTS',
  /** ADR-097: a works line of a route has no executed part yet. */
  'PART_REQUIRED',
  'WORK_DATE_IN_FUTURE',
  'LABEL_TOO_LONG',
  'NOTE_TOO_LONG',
  'PHOTOS_MISSING',
  'PHOTOS_TOO_MANY',
  /** There are warnings and the user has not accepted them yet. */
  'WARNINGS_NOT_ACCEPTED',
] as const;
export type ProblemCode = (typeof PROBLEM_CODES)[number];

export interface Problem {
  code: ProblemCode;
  /** The row the problem is on, when it is on one. */
  lineKey?: string;
}

export interface ProblemContext {
  bundle: Pick<OfflineBundle, 'catalog' | 'materials'>;
  feature: MapFeature | null;
  today: string;
  unsyncedByContractorLine: Readonly<Record<string, string>>;
  photoCount: number;
  photosMissing: number;
}

export function recordingProblems(draft: RecordingDraft, ctx: ProblemContext): Problem[] {
  const problems: Problem[] = [];
  if (draft.target === null) problems.push({ code: 'NO_TARGET' });
  if (draft.workType === null) problems.push({ code: 'NO_ACTIVITY' });
  if (draft.lines.length === 0) problems.push({ code: 'NO_LINES' });
  const hasCabinet = ctx.feature?.hasCabinet ?? false;
  const featureType = isPlanningUpdate(draft) ? null : (ctx.feature?.type ?? null);
  const takesPart = draftTakesPart(draft, featureType);
  for (const line of draft.lines) {
    const item = ctx.bundle.catalog.find((candidate) => candidate.id === line.itemId);
    const { quantity } = resolveLine(line, item);
    const needsBox = rowNeedsBox(line, item, featureType, ctx.bundle.materials ?? []);
    if (quantity === null) {
      problems.push({
        code: item?.needsDimensions ? 'DIMENSIONS_INVALID' : 'QUANTITY_INVALID',
        lineKey: line.key,
      });
    }
    if (materialsStateOf(line, item, quantity, hasCabinet, needsBox).kind !== 'ok') {
      problems.push({ code: 'MATERIALS', lineKey: line.key });
    }
    if (
      rowRecordsPorts(line, item, featureType) &&
      'problem' in readOdfPortDrafts(line.odfPorts ?? [])
    ) {
      problems.push({ code: 'ODF_PORTS', lineKey: line.key });
    }
    if (takesPart && partOfLine(draft, line) === null) {
      problems.push({ code: 'PART_REQUIRED', lineKey: line.key });
    }
  }
  for (const overrun of contractorOverruns(
    draft,
    ctx.bundle.catalog,
    ctx.unsyncedByContractorLine,
  )) {
    problems.push({ code: 'CONTRACTOR_QUANTITY_EXCEEDED', lineKey: overrun.lineKey });
  }
  if (draft.workDate !== null && draft.workDate > ctx.today) {
    problems.push({ code: 'WORK_DATE_IN_FUTURE' });
  }
  if (draft.label.trim().length > EXECUTION_LIMITS.labelMaxLength) {
    problems.push({ code: 'LABEL_TOO_LONG' });
  }
  if (draft.note.trim().length > EXECUTION_LIMITS.noteMaxLength) {
    problems.push({ code: 'NOTE_TOO_LONG' });
  }
  if (ctx.photosMissing > 0) problems.push({ code: 'PHOTOS_MISSING' });
  if (ctx.photoCount > EXECUTION_LIMITS.maxPhotosPerUpdate)
    problems.push({ code: 'PHOTOS_TOO_MANY' });
  return problems;
}

// ---------- the operation ----------

export interface BuildInput {
  draft: RecordingDraft;
  bundle: Pick<OfflineBundle, 'catalog' | 'revision'>;
  drawingId: string;
  feature: MapFeature | null;
  /** The photos in order; their ids are made here, new on every save. */
  photos: readonly {
    requirementKey: string;
    sha256: string;
    sizeBytes: number;
    takenAt: string;
    gps: GpsFix | null;
  }[];
  gps: GpsFix | null;
  clientOpId: string;
  capturedAt: Date;
  warnings: readonly ClientWarning[];
  newId: () => string;
}

/**
 * The operation of a finished draft, validated with the shared contract. Works lines only: the
 * materials of a line go with it (ADR-066), never as `material` lines.
 */
export function buildRecordOp(input: BuildInput): RecordUpdateOp {
  const { draft, bundle, feature } = input;
  if (!draft.workType || !bundle.revision) throw new Error('Nothing to record');
  const hasCabinet = feature?.hasCabinet ?? false;
  const featureType = isPlanningUpdate(draft) ? null : (feature?.type ?? null);
  const lines = draft.lines.map((line) => {
    const item = bundle.catalog.find((candidate) => candidate.id === line.itemId);
    const { quantity, dimensions } = resolveLine(line, item);
    const ports = rowRecordsPorts(line, item, featureType)
      ? readOdfPortDrafts(line.odfPorts ?? [])
      : { ranges: [] };
    if ('problem' in ports) throw new Error('The ODF ports are not valid');
    const part = draftTakesPart(draft, featureType) ? partOfLine(draft, line) : null;
    const built = buildMaterials(line.materials, hasCabinet);
    if (!built.ok) throw new Error('The materials are not valid');
    const materials = built.materials.map(({ name, quantity: amount, details }) => ({
      name,
      quantity: amount,
      details,
    }));
    return {
      workOrderItemId: line.itemId,
      quantity,
      role: 'work' as const,
      performer: line.performer,
      dimensions,
      ...(materials.length > 0 ? { materials } : {}),
      ...(ports.ranges.length > 0 ? { odfPorts: ports.ranges } : {}),
      ...(part ? { part } : {}),
    };
  });
  const label = draft.label.trim();
  const note = draft.note.trim();
  return RecordUpdateOpSchema.parse({
    kind: 'execution_update.record',
    clientOpId: input.clientOpId,
    capturedAt: input.capturedAt.toISOString(),
    payload: {
      featureId: draft.target?.kind === 'feature' ? draft.target.featureId : null,
      drawingId: draft.target?.kind === 'planning' ? input.drawingId : null,
      designRevisionId: bundle.revision.id,
      workType: draft.workType,
      lines,
      label: label === '' ? null : label,
      note: note === '' ? null : note,
      gps: input.gps,
      photos: input.photos.map((photo) => ({
        photoId: input.newId(),
        requirementKey: photo.requirementKey,
        sha256: photo.sha256,
        sizeBytes: photo.sizeBytes,
        contentType: 'image/jpeg',
        takenAt: photo.takenAt,
        gps: photo.gps,
      })),
      acknowledgedWarnings: draft.acknowledged.filter((warning) =>
        input.warnings.includes(warning),
      ),
      workDate: workDateOf(draft, workDayOf(input.capturedAt)),
    },
  });
}
