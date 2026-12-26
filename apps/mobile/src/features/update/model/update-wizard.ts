import { createProjectCrs } from '@ftth/geo';
import {
  DECIMAL4_PATTERN,
  LineDimensionsSchema,
  RecordUpdateOpSchema,
  elementKeyOf,
  buildMaterials,
  groupsForElement,
  checkDraft,
  lineProblemOf,
  normalizeDecimalInput,
  needsBoxMaterial,
  coreRangeOfLine,
  offeredForLine,
  performerKeyOf,
  performerScopeOf,
  readOdfPortDrafts,
  recordsOdfPorts,
  takesPart,
  volumeOf,
  workDayOf,
  type DrawingKind,
  type ElementKey,
  type GroupedLines,
  type LineDimensions,
  type LinePart,
  type CatalogContractor,
  type CatalogItem,
  type ClientWarning,
  type GpsFix,
  type LinePerformer,
  type MaterialDraft,
  type MaterialFailure,
  type OdfPortDraft,
  type OfferedMaterial,
  type OfflineBundle,
  type OfflineFeature,
  type PhotoRequirement,
  type RecordUpdateOp,
  type WorkType,
} from '@ftth/shared';
import type { OutboxEntry } from '@ftth/sync';
import { distanceToFeature } from '../../cad/model/viewport';
import {
  addQuantities,
  compareQuantities,
  isZeroQuantity,
  remainingQuantity,
  stepQuantity,
} from '../../../shared/model/quantity';

/**
 * The fixed steps of the update tool (plan, "مبادئ UI/UX"):
 * activity › work items (each with its materials, ADR-066) › executed part (a route only, ADR-097) ›
 * label & location › photos › review.
 * The separate materials step is gone: a material is recorded under its works line, never as a
 * `material` line (owner 2026-12-01, same as the web recording screen of ADR-067).
 */
export const UPDATE_STEPS = ['activity', 'work', 'part', 'location', 'photos', 'review'] as const;
export type UpdateStep = (typeof UPDATE_STEPS)[number];

export interface CapturedPhoto {
  photoId: string;
  requirementKey: string;
  fileUri: string;
  sha256: string;
  sizeBytes: number;
  takenAt: string;
  gps: GpsFix | null;
}

export interface WorkLine {
  itemId: string;
  performer: LinePerformer;
  /** Decimal string, never zero (a zero line is removed). */
  quantity: string;
  /** ADR-056: typed length × width × depth of a digging line; then `quantity` is their volume. */
  dimensions?: LineDimensions | null;
}

export const SELF_PERFORMER: LinePerformer = { kind: 'self' };

/**
 * What the update is recorded on: a tapped element, or the «التخطيط» button of a drawing (ADR-056)
 * which has no element.
 */
export type UpdateTarget =
  { kind: 'feature'; feature: OfflineFeature } | { kind: 'planning'; drawingId: string };

export interface UpdateDraft {
  target: UpdateTarget;
  step: UpdateStep;
  workType: WorkType | null;
  /**
   * Work lines (ADR-052): one per work-order item and performer, so one item may be split between
   * contractors and the company itself. A performer appears once per item.
   */
  work: readonly WorkLine[];
  /**
   * ADR-066: the materials of each works line, by `lineKeyOf(itemId, performer)`. Kept apart from
   * `work` so a line stepped down to zero (or with its dimensions being retyped) does not lose
   * them; only the materials of lines still in `work` are checked and sent.
   */
  lineMaterials: Readonly<Record<string, readonly MaterialDraft[]>>;
  /**
   * ADR-085: the box's ports in the cabinet as typed under a line that records them, by
   * `lineKeyOf(itemId, performer)`; absent = none typed. Optional.
   */
  linePorts?: Readonly<Record<string, readonly OdfPortDraft[]>>;
  label: string;
  note: string;
  gps: GpsFix | null;
  photos: readonly CapturedPhoto[];
  /** Warnings the supervisor has seen and accepted on the review step. */
  acknowledged: readonly ClientWarning[];
  /**
   * ADR-057: the day the work was done (YYYY-MM-DD, Africa/Cairo), picked on the work step: today
   * or any earlier day. null = today (the day of saving).
   */
  workDate?: string | null;
  /**
   * ADR-097: the part of the route the work was done on, one for the whole recording; a works line
   * may have its own (`linePart`). Only a route has parts. Kept with the draft, never read as a
   * quantity: the supervisor types the quantity.
   */
  part?: LinePart | null;
  /** The part of one works line that differs from `part`, by `lineKeyOf(itemId, performer)`. */
  linePart?: Readonly<Record<string, LinePart>>;
}

const emptyDraft = (target: UpdateTarget): UpdateDraft => ({
  target,
  step: 'activity',
  workType: null,
  work: [],
  lineMaterials: {},
  label: '',
  note: '',
  gps: null,
  photos: [],
  acknowledged: [],
  workDate: null,
});

export function startDraft(feature: OfflineFeature): UpdateDraft {
  return { ...emptyDraft({ kind: 'feature', feature }), label: feature.code ?? '' };
}

/**
 * «التخطيط» (ADR-056): no element, so no label to default and no GPS distance. The activity is
 * planning already, so the supervisor starts at the work step (back still reaches the activity).
 */
export function startPlanningDraft(drawingId: string): UpdateDraft {
  return {
    ...emptyDraft({ kind: 'planning', drawingId }),
    step: 'work',
    workType: 'planning',
  };
}

const startOf = (target: UpdateTarget): UpdateDraft =>
  target.kind === 'feature' ? startDraft(target.feature) : startPlanningDraft(target.drawingId);

/**
 * Whether leaving now would lose something the supervisor entered (owner trial 2026-12-21): a
 * line, a material, a photo, a label or note of his own, or a picked work date.
 */
export function hasEntries(draft: UpdateDraft): boolean {
  const start = startOf(draft.target);
  return (
    draft.work.length > 0 ||
    Object.values(draft.lineMaterials).some((materials) => materials.length > 0) ||
    Object.values(draft.linePorts ?? {}).some((rows) =>
      rows.some((row) => Object.values(row).some((text) => text.trim() !== '')),
    ) ||
    draft.photos.length > 0 ||
    draft.label !== start.label ||
    draft.note.trim() !== '' ||
    (draft.workDate ?? null) !== null ||
    (draft.part ?? null) !== null ||
    Object.keys(draft.linePart ?? {}).length > 0
  );
}

/**
 * «حذف التعديلات» on the work step's «رجوع»: everything entered goes back to its start and the
 * supervisor is on the activity step, the activity still picked.
 */
export function discardEntries(draft: UpdateDraft): UpdateDraft {
  return { ...startOf(draft.target), step: 'activity', workType: draft.workType };
}

/** The tapped element of the draft; null for a «التخطيط» update. */
export const featureOf = (draft: Pick<UpdateDraft, 'target'>): OfflineFeature | null =>
  draft.target.kind === 'feature' ? draft.target.feature : null;

/** The kind of the drawing the bundle shows; General when the server does not say (older bundle). */
export function currentDrawingKind(
  bundle: Pick<OfflineBundle, 'drawings' | 'revision'>,
): DrawingKind {
  const drawingId = bundle.revision?.drawingId;
  return bundle.drawings.find((d) => d.drawingId === drawingId)?.kind ?? 'general';
}

/** The element whose main groups the supervisor sees (ADR-056). */
export function elementOfDraft(draft: Pick<UpdateDraft, 'target'>, kind: DrawingKind): ElementKey {
  return draft.target.kind === 'planning'
    ? 'planning'
    : elementKeyOf(draft.target.feature.type, kind);
}

export function chooseWorkType(draft: UpdateDraft, workType: WorkType): UpdateDraft {
  // Changing the activity drops lines of the previous one: items belong to one work type. The
  // part belongs to the element, so it stays; a part of one line goes with the line.
  if (draft.workType === workType) return draft;
  return { ...draft, workType, work: [], lineMaterials: {}, linePart: {} };
}

/**
 * The recording is moved to another element: the lines stay, the part does not (it is a place on
 * the route that was picked), and the label starts from the new element's code.
 */
export function retarget(draft: UpdateDraft, feature: OfflineFeature): UpdateDraft {
  if (draft.target.kind === 'feature' && draft.target.feature.id === feature.id) return draft;
  return {
    ...draft,
    target: { kind: 'feature', feature },
    label: feature.code ?? '',
    part: null,
    linePart: {},
  };
}

const isLine = (line: WorkLine, itemId: string, performer: LinePerformer): boolean =>
  line.itemId === itemId && performerKeyOf(line.performer) === performerKeyOf(performer);

export const workQuantity = (
  draft: Pick<UpdateDraft, 'work'>,
  itemId: string,
  performer: LinePerformer,
): string => draft.work.find((line) => isLine(line, itemId, performer))?.quantity ?? '0';

/**
 * Stepper buttons on a work line of one performer. The same performer on the same item is one
 * line (a performer appears once per work-order line); another performer adds another line.
 */
export function stepWork(
  draft: UpdateDraft,
  itemId: string,
  performer: LinePerformer,
  delta: number,
): UpdateDraft {
  // A dimensioned line takes its quantity from L × W × D, never from the stepper.
  if (draft.work.find((line) => isLine(line, itemId, performer))?.dimensions) return draft;
  const next = stepQuantity(workQuantity(draft, itemId, performer), delta);
  const work = draft.work.some((line) => isLine(line, itemId, performer))
    ? draft.work.map((line) =>
        isLine(line, itemId, performer) ? { ...line, quantity: next } : line,
      )
    : [...draft.work, { itemId, performer, quantity: next }];
  return { ...draft, work: work.filter((line) => !isZeroQuantity(line.quantity)) };
}

/**
 * A typed quantity (user test item 27: 70 m took 7 taps of «+10»): Arabic digits and decimal
 * marks converted; empty is zero. Null when it is not a quantity of up to 4 decimals.
 */
export function parseTypedQuantity(text: string): string | null {
  const typed = normalizeDecimalInput(text);
  if (typed === '') return '0';
  return DECIMAL4_PATTERN.test(typed) ? typed : null;
}

/** The quantity of a works line as typed; zero clears the line, as the buttons do. */
export function setWorkQuantity(
  draft: UpdateDraft,
  itemId: string,
  performer: LinePerformer,
  quantity: string,
): UpdateDraft {
  // A dimensioned line takes its quantity from L × W × D, never typed.
  if (draft.work.find((line) => isLine(line, itemId, performer))?.dimensions) return draft;
  const work = draft.work.some((line) => isLine(line, itemId, performer))
    ? draft.work.map((line) => (isLine(line, itemId, performer) ? { ...line, quantity } : line))
    : [...draft.work, { itemId, performer, quantity }];
  return { ...draft, work: work.filter((line) => !isZeroQuantity(line.quantity)) };
}

export const dimensionsOf = (
  draft: Pick<UpdateDraft, 'work'>,
  itemId: string,
  performer: LinePerformer,
): LineDimensions | null =>
  draft.work.find((line) => isLine(line, itemId, performer))?.dimensions ?? null;

/** The three typed texts of a digging line (metres). */
export interface DimensionTexts {
  lengthM: string;
  widthM: string;
  depthM: string;
}

/** The typed texts as dimensions, or null while any is empty, malformed, zero or over 4 decimals. */
export function parseDimensions(texts: DimensionTexts): LineDimensions | null {
  const parsed = LineDimensionsSchema.safeParse({
    lengthM: normalizeDecimalInput(texts.lengthM),
    widthM: normalizeDecimalInput(texts.widthM),
    depthM: normalizeDecimalInput(texts.depthM),
  });
  return parsed.success ? parsed.data : null;
}

/**
 * Sets (or with null clears) the dimensions of a line of one performer; the quantity is their
 * product, never typed. One dimension set per line and performer: editing replaces it.
 */
export function setWorkDimensions(
  draft: UpdateDraft,
  itemId: string,
  performer: LinePerformer,
  dimensions: LineDimensions | null,
): UpdateDraft {
  const others = draft.work.filter((line) => !isLine(line, itemId, performer));
  if (!dimensions) return { ...draft, work: others };
  const quantity = volumeOf(dimensions);
  if (isZeroQuantity(quantity)) return { ...draft, work: others };
  const existing = draft.work.findIndex((line) => isLine(line, itemId, performer));
  const line: WorkLine = { itemId, performer, quantity, dimensions };
  const work =
    existing === -1
      ? [...others, line]
      : draft.work.map((current, index) => (index === existing ? line : current));
  return { ...draft, work };
}

/** Total typed on one item (all performers), '0' when nothing. */
export function enteredQuantity(draft: Pick<UpdateDraft, 'work'>, itemId: string): string {
  return addQuantities(
    '0',
    ...draft.work.filter((line) => line.itemId === itemId).map((line) => line.quantity),
  );
}

// ---------- the executed part of a route (ADR-097) ----------

/** Only a route's works lines carry a part, and never a «التخطيط» update. */
export const needsPart = (draft: Pick<UpdateDraft, 'target' | 'workType'>): boolean => {
  const feature = featureOf(draft);
  return feature !== null && draft.workType !== 'planning' && takesPart(feature.type);
};

/** The steps of this draft in order: the part step only for a route. */
export const stepsOf = (draft: Pick<UpdateDraft, 'target' | 'workType'>): readonly UpdateStep[] =>
  needsPart(draft) ? UPDATE_STEPS : UPDATE_STEPS.filter((step) => step !== 'part');

/** The part chosen for this line alone, or null when it follows the common one. */
export const ownPartOf = (
  draft: Pick<UpdateDraft, 'linePart'>,
  itemId: string,
  performer: LinePerformer,
): LinePart | null => draft.linePart?.[lineKeyOf(itemId, performer)] ?? null;

/** The part of a works line: its own, else the common one; null = not marked yet. */
export const partOfLine = (
  draft: Pick<UpdateDraft, 'part' | 'linePart'>,
  itemId: string,
  performer: LinePerformer,
): LinePart | null => ownPartOf(draft, itemId, performer) ?? draft.part ?? null;

/** The common part (null clears it). */
export const setPart = (draft: UpdateDraft, part: LinePart | null): UpdateDraft => ({
  ...draft,
  part,
});

/** The part of one line (null: it follows the common part again). */
export function setLinePart(
  draft: UpdateDraft,
  itemId: string,
  performer: LinePerformer,
  part: LinePart | null,
): UpdateDraft {
  const key = lineKeyOf(itemId, performer);
  const others = Object.entries(draft.linePart ?? {}).filter(([entry]) => entry !== key);
  return { ...draft, linePart: Object.fromEntries(part ? [...others, [key, part]] : others) };
}

/** Works lines of a route that have no part yet. */
export const linesWithoutPart = (draft: UpdateDraft): readonly WorkLine[] =>
  needsPart(draft)
    ? draft.work.filter((line) => partOfLine(draft, line.itemId, line.performer) === null)
    : [];

/** The works lines that follow the common part. */
export const linesOnCommonPart = (draft: UpdateDraft): readonly WorkLine[] =>
  draft.work.filter((line) => ownPartOf(draft, line.itemId, line.performer) === null);

// ---------- materials of a works line (ADR-066) ----------

/** The key of a works line: a performer appears once per work-order line. */
export const lineKeyOf = (itemId: string, performer: LinePerformer): string =>
  `${itemId}:${performerKeyOf(performer)}`;

/** The element belongs to a cabinet (`materialDetailRule`); false on «التخطيط». */
export const hasCabinetOf = (draft: Pick<UpdateDraft, 'target'>): boolean =>
  featureOf(draft)?.hasCabinet ?? false;

/** The main group of a catalog line (null: ungrouped); materials are offered by it. */
export const mainGroupOf = (item: Pick<CatalogItem, 'group'> | undefined): string | null =>
  item?.group?.main ?? null;

/**
 * What may be recorded under a works line of `item`: the contract's list (from the bundle) of the
 * line's main group and the element's type. Nothing on «التخطيط» (no element, or that activity),
 * nor from an older server that sends no list.
 */
export function offeredMaterialsFor(
  bundle: Pick<OfflineBundle, 'materials'>,
  draft: Pick<UpdateDraft, 'target' | 'workType'>,
  item: Pick<CatalogItem, 'group' | 'description'>,
): OfferedMaterial[] {
  const feature = featureOf(draft);
  if (feature === null || draft.workType === 'planning') return [];
  // ADR-095: a cable only inside the capacity the line names.
  return offeredForLine(
    bundle.materials ?? [],
    mainGroupOf(item),
    feature.type,
    coreRangeOfLine(item),
  );
}

/**
 * ADR-084: the works line installs a box (a BOX line on a box, given whole or its part «تركيب
 * البوكس», read from the contractor line or the own crew's part) and a box material is offered
 * under it (`offered`, from `offeredMaterialsFor`), so it is not saved without one.
 */
export function workLineNeedsBox(
  draft: Pick<UpdateDraft, 'target' | 'workType'>,
  performer: LinePerformer,
  item: Pick<CatalogItem, 'group' | 'contractors'> | undefined,
  offered: readonly OfferedMaterial[],
): boolean {
  const feature = featureOf(draft);
  if (!item || feature === null || draft.workType === 'planning') return false;
  return needsBoxMaterial(
    {
      featureType: feature.type,
      main: mainGroupOf(item),
      scope: performerScopeOf(performer, item.contractors),
    },
    offered,
  );
}

/**
 * ADR-085: the works line records where the box lands in the cabinet (a BOX line on a box, given
 * whole or its part «لحام البوكس»); never on «التخطيط».
 */
export function workLineRecordsPorts(
  draft: Pick<UpdateDraft, 'target' | 'workType'>,
  performer: LinePerformer,
  item: Pick<CatalogItem, 'group' | 'contractors'> | undefined,
): boolean {
  const feature = featureOf(draft);
  if (!item || feature === null || draft.workType === 'planning') return false;
  return recordsOdfPorts({
    featureType: feature.type,
    main: mainGroupOf(item),
    scope: performerScopeOf(performer, item.contractors),
  });
}

export const portsOfLine = (
  draft: Pick<UpdateDraft, 'linePorts'>,
  itemId: string,
  performer: LinePerformer,
): readonly OdfPortDraft[] => draft.linePorts?.[lineKeyOf(itemId, performer)] ?? [];

export function setLinePorts(
  draft: UpdateDraft,
  itemId: string,
  performer: LinePerformer,
  ports: readonly OdfPortDraft[],
): UpdateDraft {
  const key = lineKeyOf(itemId, performer);
  return { ...draft, linePorts: { ...(draft.linePorts ?? {}), [key]: ports } };
}

/** True when a row of the ports typed under the line is incomplete or wrong. */
export const linePortsBlocked = (
  draft: Pick<UpdateDraft, 'linePorts'>,
  line: Pick<WorkLine, 'itemId' | 'performer'>,
): boolean => 'problem' in readOdfPortDrafts(portsOfLine(draft, line.itemId, line.performer));

export const materialsOfLine = (
  draft: Pick<UpdateDraft, 'lineMaterials'>,
  itemId: string,
  performer: LinePerformer,
): readonly MaterialDraft[] => draft.lineMaterials[lineKeyOf(itemId, performer)] ?? [];

export function setLineMaterials(
  draft: UpdateDraft,
  itemId: string,
  performer: LinePerformer,
  materials: readonly MaterialDraft[],
): UpdateDraft {
  const key = lineKeyOf(itemId, performer);
  const others = Object.entries(draft.lineMaterials).filter(([entry]) => entry !== key);
  return {
    ...draft,
    lineMaterials: Object.fromEntries(
      materials.length > 0 ? [...others, [key, materials]] : others,
    ),
  };
}

/** The works lines still in the draft with the materials typed under them. */
function linesWithMaterials(draft: Pick<UpdateDraft, 'work' | 'lineMaterials'>) {
  return draft.work.flatMap((line) => {
    const materials = materialsOfLine(draft, line.itemId, line.performer);
    return materials.length > 0 ? [{ line, materials }] : [];
  });
}

/** Materials recorded with the lines of this update (for the review). */
export const materialCount = (draft: Pick<UpdateDraft, 'work' | 'lineMaterials'>): number =>
  linesWithMaterials(draft).reduce((sum, { materials }) => sum + materials.length, 0);

/**
 * The shared check the server runs on the materials of one works line (drum, the blown cable
 * against the blowing quantity, a detail, ADR-084 the box of a box installation: `needsBox`, from
 * `workLineNeedsBox`); null when there is nothing to say yet.
 */
export function lineMaterialsFailure(
  draft: Pick<UpdateDraft, 'target' | 'lineMaterials'>,
  line: WorkLine,
  item: Pick<CatalogItem, 'group'> | undefined,
  needsBox: boolean,
): MaterialFailure | null {
  const materials = materialsOfLine(draft, line.itemId, line.performer);
  if (materials.length === 0 && !needsBox) return null;
  return lineProblemOf(
    { main: mainGroupOf(item), quantity: line.quantity, needsBox },
    materials,
    hasCabinetOf(draft),
  );
}

/** True when the materials of a works line block saving: a field empty or wrong, or a refusal. */
export function lineMaterialsBlocked(
  draft: Pick<UpdateDraft, 'target' | 'lineMaterials'>,
  line: WorkLine,
  item: Pick<CatalogItem, 'group'> | undefined,
  needsBox: boolean,
): boolean {
  const materials = materialsOfLine(draft, line.itemId, line.performer);
  if (materials.length === 0 && !needsBox) return false;
  const hasCabinet = hasCabinetOf(draft);
  return (
    materials.some((material) =>
      checkDraft(material, hasCabinet).some((problem) => !problem.onSave),
    ) || lineMaterialsFailure(draft, line, item, needsBox) !== null
  );
}

/**
 * A material of the line has a required field still empty (PR 7): like «nothing chosen yet» of
 * user test item 26, not red before «التالي», which stays open to say it at the field.
 */
export function lineMaterialsIncomplete(
  draft: Pick<UpdateDraft, 'target' | 'lineMaterials'>,
  line: WorkLine,
): boolean {
  const hasCabinet = hasCabinetOf(draft);
  return materialsOfLine(draft, line.itemId, line.performer).some((material) =>
    checkDraft(material, hasCabinet).some((problem) => problem.onSave),
  );
}

// ---------- group navigation (ADR-056) ----------

/** Where the supervisor is in element › main group › sub group; both null at the first level. */
export interface GroupPath {
  main: string | null;
  sub: string | null;
}

export const ROOT_PATH: GroupPath = { main: null, sub: null };

export type GroupView =
  | { level: 'main'; mains: { name: string; lines: CatalogItem[] }[] }
  | {
      level: 'sub';
      main: string;
      subs: { name: string; lines: CatalogItem[] }[];
      /** Lines of the main group with no sub group, shown directly. */
      direct: CatalogItem[];
    }
  | { level: 'lines'; main: string; sub: string; lines: CatalogItem[] };

/** An older server sends no map: keep the flat list as before. */
export const usesGroups = (bundle: Pick<OfflineBundle, 'elementGroups'>): boolean =>
  bundle.elementGroups.length > 0;

/** The groups the device offers under an element (ADR-056), lines narrowed by the activity. */
export function groupedLinesFor(
  bundle: Pick<OfflineBundle, 'elementGroups'>,
  element: ElementKey,
  items: readonly CatalogItem[],
): GroupedLines<CatalogItem>[] {
  return groupsForElement(bundle.elementGroups, element, items);
}

export function groupView(
  groups: readonly GroupedLines<CatalogItem>[],
  path: GroupPath,
): GroupView {
  const main = path.main === null ? undefined : groups.find((g) => g.main === path.main);
  if (!main) {
    return {
      level: 'main',
      mains: groups.map((g) => ({ name: g.main, lines: g.subs.flatMap((s) => s.items) })),
    };
  }
  const sub = path.sub === null ? undefined : main.subs.find((s) => s.sub === path.sub);
  if (sub && sub.sub !== null) {
    return { level: 'lines', main: main.main, sub: sub.sub, lines: sub.items };
  }
  return {
    level: 'sub',
    main: main.main,
    subs: main.subs.flatMap((s) => (s.sub === null ? [] : [{ name: s.sub, lines: s.items }])),
    direct: main.subs.find((s) => s.sub === null)?.items ?? [],
  };
}

export const openMain = (main: string): GroupPath => ({ main, sub: null });
export const openSub = (path: GroupPath, sub: string): GroupPath => ({ main: path.main, sub });

/** One level up; the root stays the root. */
export function groupBack(path: GroupPath): GroupPath {
  return path.sub !== null ? { main: path.main, sub: null } : ROOT_PATH;
}

/** ADR-057: the work date of the draft; `today` is the Cairo day of now. */
export const workDateOf = (draft: Pick<UpdateDraft, 'workDate'>, today: string): string =>
  draft.workDate ?? today;

/** ADR-057: a contractor is offered from his registration day on (unknown date: the server decides). */
export const registeredBy = (contractor: Pick<CatalogContractor, 'registeredOn'>, day: string) =>
  contractor.registeredOn === null || contractor.registeredOn <= day;

/**
 * ADR-057: pick the work date — today or earlier, never later (a later day is brought back to
 * today). Work lines of contractors not yet registered on that day are dropped, since the phone no
 * longer offers them.
 */
export function setWorkDate(
  draft: UpdateDraft,
  day: string,
  today: string,
  catalog: readonly CatalogItem[],
): UpdateDraft {
  const picked = day >= today ? null : day;
  const effective = picked ?? today;
  const work = draft.work.filter((line) => {
    if (line.performer.kind !== 'contractor') return true;
    const lineId = line.performer.contractorLineId;
    const contractor = catalog
      .find((item) => item.id === line.itemId)
      ?.contractors.find((candidate) => candidate.contractorLineId === lineId);
    return !contractor || registeredBy(contractor, effective);
  });
  return { ...draft, workDate: picked, work };
}

/** Quantity left of a contractor line on this phone: bundle numbers minus the own unsent updates. */
export function contractorLeft(
  contractor: Pick<CatalogContractor, 'quantity' | 'recordedQuantity' | 'contractorLineId'>,
  unsyncedByContractorLine: Readonly<Record<string, string>>,
): string {
  return remainingQuantity(
    contractor.quantity,
    contractor.recordedQuantity,
    unsyncedByContractorLine[contractor.contractorLineId] ?? '0',
  );
}

export interface ContractorOverrun {
  itemId: string;
  contractor: CatalogContractor;
  left: string;
}

/** Contractor lines whose typed quantity is above what is left of them (saving is blocked). */
export function contractorOverruns(
  draft: Pick<UpdateDraft, 'work'>,
  catalog: readonly CatalogItem[],
  unsyncedByContractorLine: Readonly<Record<string, string>>,
): ContractorOverrun[] {
  return draft.work.flatMap((line): ContractorOverrun[] => {
    if (line.performer.kind !== 'contractor') return [];
    const lineId = line.performer.contractorLineId;
    const contractor = catalog
      .find((item) => item.id === line.itemId)
      ?.contractors.find((candidate) => candidate.contractorLineId === lineId);
    // A contractor line the bundle does not know cannot be checked here; the server decides.
    if (!contractor) return [];
    const left = contractorLeft(contractor, unsyncedByContractorLine);
    return compareQuantities(line.quantity, left) > 0
      ? [{ itemId: line.itemId, contractor, left }]
      : [];
  });
}

/**
 * Whether the bundle built at `bundleServerTime` leaves this outbox entry out of its numbers, so
 * the phone adds it itself. The bundle is refreshed quietly while the site map is open, so this
 * must hold at any moment, and never lean on the phone's clock (it may be wrong):
 * - not sent yet (`pending`): the server does not have it, whenever it was captured;
 * - refused (`rejected`): nobody counts it;
 * - applied: the push answer's `serverTime` is stamped after the server saved it, and the bundle's
 *   `serverTime` before it reads the quantities, so a bundle at or after `appliedAt` counts it.
 *   An answer later than the bundle may still be counted by it (the two crossed): counting it on
 *   the phone too only shows less left until the next refresh, never more;
 * - applied by an older app version (no `appliedAt`): the capture time, as before.
 */
export function bundleLacks(entry: OutboxEntry, bundleServerTime: string): boolean {
  if (entry.state === 'pending') return true;
  if (entry.state === 'rejected') return false;
  if (entry.appliedAt) return !(Date.parse(entry.appliedAt) <= Date.parse(bundleServerTime));
  return entry.op.capturedAt >= bundleServerTime;
}

/**
 * What this device recorded that the bundle does not count (see `bundleLacks`): per item, and per
 * contractor line (work lines only).
 */
export function unsyncedTotals(
  entries: readonly OutboxEntry[],
  since: string,
): { byItem: Record<string, string>; byContractorLine: Record<string, string> } {
  const byItem: Record<string, string> = {};
  const byContractorLine: Record<string, string> = {};
  for (const entry of entries) {
    if (entry.op.kind !== 'execution_update.record') continue;
    if (!bundleLacks(entry, since)) continue;
    for (const line of entry.op.payload.lines) {
      byItem[line.workOrderItemId] = addQuantities(
        byItem[line.workOrderItemId] ?? '0',
        line.quantity,
      );
      if (line.performer?.kind === 'contractor') {
        const id = line.performer.contractorLineId;
        byContractorLine[id] = addQuantities(byContractorLine[id] ?? '0', line.quantity);
      }
    }
  }
  return { byItem, byContractorLine };
}

/**
 * Items offered in steps 2 and 3: the project's work-order items of the chosen activity. Phase 2
 * will narrow them by feature type (`type_rules`) and split work from materials (BOQ kind);
 * until then both steps offer the same list (ADR-023).
 */
export function itemsForActivity(
  catalog: readonly CatalogItem[],
  workType: WorkType | null,
): CatalogItem[] {
  if (!workType) return [];
  return catalog.filter((item) => item.workType === workType);
}

export function photoRequirementsFor(
  bundle: Pick<OfflineBundle, 'settings'>,
  workType: WorkType | null,
): PhotoRequirement[] {
  const rules = bundle.settings.photoRequirements;
  if (rules.status === 'available' && workType && rules.byWorkType[workType]) {
    return rules.byWorkType[workType] ?? [];
  }
  return rules.fallback;
}

export function missingPhotos(
  draft: UpdateDraft,
  requirements: readonly PhotoRequirement[],
): PhotoRequirement[] {
  return requirements
    .map((requirement) => ({
      key: requirement.key,
      minCount:
        requirement.minCount -
        draft.photos.filter((photo) => photo.requirementKey === requirement.key).length,
    }))
    .filter((requirement) => requirement.minCount > 0);
}

export type StepProblem =
  | 'NO_ACTIVITY'
  | 'NO_LINES'
  | 'LABEL_TOO_LONG'
  | 'NOTE_TOO_LONG'
  | 'PHOTOS_MISSING'
  | 'CONTRACTOR_QUANTITY_EXCEEDED'
  | 'WORK_DATE_IN_FUTURE'
  | 'MATERIALS'
  | 'MATERIALS_EMPTY'
  | 'ODF_PORTS'
  | 'PART_MISSING';

/**
 * «Nothing chosen yet» (user test item 26): not an error before the supervisor presses «التالي»,
 * which stays open to say what is missing. Other problems come from what was typed: shown at
 * once, and «التالي» stays closed.
 */
const WAITS_FOR_INPUT: readonly StepProblem[] = [
  'NO_ACTIVITY',
  'NO_LINES',
  'PHOTOS_MISSING',
  'MATERIALS_EMPTY',
  'PART_MISSING',
];

export const visibleProblems = (
  problems: readonly StepProblem[],
  nextPressed: boolean,
): StepProblem[] =>
  nextPressed ? [...problems] : problems.filter((problem) => !WAITS_FOR_INPUT.includes(problem));

export const nextBlocked = (problems: readonly StepProblem[]): boolean =>
  problems.some((problem) => !WAITS_FOR_INPUT.includes(problem));

/** What the phone knows about contractor quantities (for the block of ADR-052). */
export interface ContractorContext {
  catalog: readonly CatalogItem[];
  unsyncedByContractorLine: Readonly<Record<string, string>>;
  /** ADR-057: the Cairo day of now, to check the work date. */
  today?: string;
  /** ADR-084: the contract's materials list (`OfflineBundle.materials`), for a box installation. */
  materials?: OfflineBundle['materials'];
}

/** What blocks leaving `step` (save stays locked until mandatory photos are complete, plan). */
export function stepProblems(
  draft: UpdateDraft,
  step: UpdateStep,
  requirements: readonly PhotoRequirement[],
  contractors?: ContractorContext,
): StepProblem[] {
  switch (step) {
    case 'activity':
      return draft.workType ? [] : ['NO_ACTIVITY'];
    case 'work': {
      const problems: StepProblem[] = [];
      // An update records at least one works line; its materials go with it (ADR-066).
      if (draft.work.length === 0) problems.push('NO_LINES');
      // ADR-057: a work date kept past midnight in the future cannot happen (setWorkDate clamps);
      // this guards a draft built by other code.
      if (contractors?.today && draft.workDate && draft.workDate > contractors.today) {
        problems.push('WORK_DATE_IN_FUTURE');
      }
      if (
        contractors &&
        contractorOverruns(draft, contractors.catalog, contractors.unsyncedByContractorLine)
          .length > 0
      ) {
        problems.push('CONTRACTOR_QUANTITY_EXCEEDED');
      }
      const catalog = contractors?.catalog ?? [];
      const list = { materials: contractors?.materials };
      if (
        draft.work.some((line) => {
          const item = catalog.find((candidate) => candidate.id === line.itemId);
          const offered = item ? offeredMaterialsFor(list, draft, item) : [];
          return lineMaterialsBlocked(
            draft,
            line,
            item,
            workLineNeedsBox(draft, line.performer, item, offered),
          );
        })
      ) {
        problems.push('MATERIALS');
      }
      if (draft.work.some((line) => lineMaterialsIncomplete(draft, line))) {
        problems.push('MATERIALS_EMPTY');
      }
      if (draft.work.some((line) => linePortsBlocked(draft, line))) problems.push('ODF_PORTS');
      return problems;
    }
    case 'part':
      return linesWithoutPart(draft).length > 0 ? ['PART_MISSING'] : [];
    case 'location': {
      const problems: StepProblem[] = [];
      if (draft.label.trim().length > 200) problems.push('LABEL_TOO_LONG');
      if (draft.note.trim().length > 2000) problems.push('NOTE_TOO_LONG');
      return problems;
    }
    case 'photos':
      return missingPhotos(draft, requirements).length > 0 ? ['PHOTOS_MISSING'] : [];
    case 'review':
      return UPDATE_STEPS.slice(0, -1).flatMap((earlier) =>
        stepProblems(draft, earlier, requirements, contractors),
      );
  }
}

export function goNext(
  draft: UpdateDraft,
  requirements: readonly PhotoRequirement[],
  contractors?: ContractorContext,
): UpdateDraft {
  if (stepProblems(draft, draft.step, requirements, contractors).length > 0) return draft;
  const steps = stepsOf(draft);
  const index = steps.indexOf(draft.step);
  return { ...draft, step: steps[Math.min(index + 1, steps.length - 1)] ?? 'review' };
}

/** Every step has a way back (plan). */
export function goBack(draft: UpdateDraft): UpdateDraft {
  const steps = stepsOf(draft);
  const index = steps.indexOf(draft.step);
  return { ...draft, step: steps[Math.max(index - 1, 0)] ?? 'activity' };
}

export interface WarningContext {
  crsEpsg: number;
  gpsWarningDistanceM: number;
  catalog: readonly CatalogItem[];
  /** Quantities this device recorded but the server does not count yet (outbox), per item. */
  unsyncedByItem: Readonly<Record<string, string>>;
}

export interface UpdateWarnings {
  /** Metres from the GPS fix to the feature, or null without a fix. */
  gpsDistanceM: number | null;
  warnings: ClientWarning[];
  /** Items whose recorded quantity would exceed the work-order quantity. */
  overrunItemIds: string[];
}

/**
 * Warnings, never blocks (plan: "منع الأخطاء مش رفضها"): GPS farther than the configured
 * distance from the feature, no GPS fix, or more than the work-order quantity recorded.
 */
export function computeWarnings(draft: UpdateDraft, ctx: WarningContext): UpdateWarnings {
  const warnings: ClientWarning[] = [];
  let gpsDistanceM: number | null = null;
  const feature = featureOf(draft);
  if (feature === null) {
    // «التخطيط» (ADR-056): there is no element to be far from; only a missing fix is reported.
    if (!draft.gps) warnings.push('GPS_UNAVAILABLE');
  } else if (draft.gps) {
    const projected = createProjectCrs(ctx.crsEpsg).fromWgs84({
      lon: draft.gps.lon,
      lat: draft.gps.lat,
    });
    gpsDistanceM = distanceToFeature(feature, projected);
    if (gpsDistanceM > ctx.gpsWarningDistanceM) warnings.push('GPS_FAR');
  } else {
    warnings.push('GPS_UNAVAILABLE');
  }

  const totals = new Map<string, string>();
  for (const { itemId, quantity } of draft.work) {
    totals.set(itemId, addQuantities(totals.get(itemId) ?? '0', quantity));
  }
  const overrunItemIds: string[] = [];
  for (const [itemId, quantity] of totals) {
    const item = ctx.catalog.find((candidate) => candidate.id === itemId);
    if (!item) continue;
    const after = addQuantities(item.recordedQuantity, ctx.unsyncedByItem[itemId] ?? '0', quantity);
    if (compareQuantities(after, item.quantity) > 0) overrunItemIds.push(itemId);
  }
  if (overrunItemIds.length > 0) warnings.push('ITEM_OVERRUN');
  return { gpsDistanceM, warnings, overrunItemIds };
}

export function acknowledge(draft: UpdateDraft, warnings: readonly ClientWarning[]): UpdateDraft {
  return { ...draft, acknowledged: [...new Set([...draft.acknowledged, ...warnings])] };
}

/** True when every current warning has been accepted on the review step. */
export function canSave(
  draft: UpdateDraft,
  requirements: readonly PhotoRequirement[],
  warnings: readonly ClientWarning[],
  contractors?: ContractorContext,
): boolean {
  return (
    stepProblems(draft, 'review', requirements, contractors).length === 0 &&
    warnings.every((warning) => draft.acknowledged.includes(warning))
  );
}

/** The outbox operation for a finished draft, validated with the shared contract. */
export function buildRecordOp(
  draft: UpdateDraft,
  input: { clientOpId: string; capturedAt: string; designRevisionId: string },
  warnings: readonly ClientWarning[],
): RecordUpdateOp {
  if (!draft.workType) throw new Error('No activity chosen');
  const hasCabinet = hasCabinetOf(draft);
  // Works lines only: the materials of a line go with it (ADR-066), never as `material` lines.
  const lines = draft.work.map((line) => {
    const built = buildMaterials(materialsOfLine(draft, line.itemId, line.performer), hasCabinet);
    if (!built.ok) throw new Error('The materials are not valid');
    const materials = built.materials.map(({ name, quantity, details }) => ({
      name,
      quantity,
      details,
    }));
    // ADR-085: typed only under a line that records them (the editor shows nowhere else).
    const ports = readOdfPortDrafts(portsOfLine(draft, line.itemId, line.performer));
    if ('problem' in ports) throw new Error('The ODF ports are not valid');
    // ADR-097: where on the route; only a route's works line carries one.
    const part = needsPart(draft) ? partOfLine(draft, line.itemId, line.performer) : null;
    return {
      workOrderItemId: line.itemId,
      quantity: line.quantity,
      role: 'work' as const,
      performer: line.performer,
      dimensions: line.dimensions ?? null,
      ...(part ? { part } : {}),
      ...(materials.length > 0 ? { materials } : {}),
      ...(ports.ranges.length > 0 ? { odfPorts: ports.ranges } : {}),
    };
  });
  const label = draft.label.trim();
  const note = draft.note.trim();
  return RecordUpdateOpSchema.parse({
    kind: 'execution_update.record',
    clientOpId: input.clientOpId,
    capturedAt: input.capturedAt,
    payload: {
      featureId: featureOf(draft)?.id ?? null,
      drawingId: draft.target.kind === 'planning' ? draft.target.drawingId : null,
      designRevisionId: input.designRevisionId,
      workType: draft.workType,
      lines,
      label: label === '' ? null : label,
      note: note === '' ? null : note,
      gps: draft.gps,
      photos: draft.photos.map((photo) => ({
        photoId: photo.photoId,
        requirementKey: photo.requirementKey,
        sha256: photo.sha256,
        sizeBytes: photo.sizeBytes,
        contentType: 'image/jpeg',
        takenAt: photo.takenAt,
        gps: photo.gps,
      })),
      acknowledgedWarnings: draft.acknowledged.filter((warning) => warnings.includes(warning)),
      // ADR-057: always sent; "today" is the Cairo day of the moment of saving.
      workDate: workDateOf(draft, workDayOf(new Date(input.capturedAt))),
    },
  });
}
