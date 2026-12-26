import {
  LineDimensionsSchema,
  ownCrewPerformers,
  performerKeyOf,
  volumeOf,
  type CatalogContractor,
  type CatalogItem,
  type ClientWarning,
  type LineDimensions,
  type LinePart,
  type LinePerformer,
  type OdfPortDraft,
  type WorkType,
} from '@ftth/shared';
import type { MaterialDraft } from '@/features/installed-materials/model/installed-materials-model';
import { parseQuantity } from './quantity';

/** Typed texts of the length × width × depth of a digging line (metres). */
export interface DimensionTexts {
  lengthM: string;
  widthM: string;
  depthM: string;
}

/** One work line as typed: one work-order line and one performer (ADR-052). */
export interface DraftLine {
  /** `itemId:performerKey`: a performer appears once per work-order line. */
  key: string;
  itemId: string;
  performer: LinePerformer;
  /** Typed quantity text (not used by a line that takes dimensions). */
  quantity: string;
  dimensions: DimensionTexts;
  /** ADR-066: the materials installed with this line. */
  materials: MaterialDraft[];
  /** ADR-085: the box's ports in the cabinet as typed; absent = none typed. */
  odfPorts?: OdfPortDraft[];
  /** ADR-097: this line has a part of its own; false = it takes the common part of the draft. */
  ownPart?: boolean;
  /** ADR-097: its own part (only read while `ownPart`); null = not marked yet. */
  part?: LinePart | null;
}

/** What is recorded on: a tapped element, or the «التخطيط» button of the drawing (ADR-056). */
export type DraftTarget = { kind: 'feature'; featureId: string } | { kind: 'planning' };

export interface RecordingDraft {
  target: DraftTarget | null;
  workType: WorkType | null;
  lines: DraftLine[];
  label: string;
  note: string;
  /** ADR-057: YYYY-MM-DD (Africa/Cairo), today or earlier; null = today. */
  workDate: string | null;
  /** Warnings the user has seen and accepted. */
  acknowledged: ClientWarning[];
  /** ADR-097: the part of the route every line takes unless it has its own; null = not marked. */
  part: LinePart | null;
}

const NO_DIMENSIONS: DimensionTexts = { lengthM: '', widthM: '', depthM: '' };

export function emptyDraft(workDate: string | null = null): RecordingDraft {
  return {
    target: null,
    workType: null,
    lines: [],
    label: '',
    note: '',
    workDate,
    acknowledged: [],
    part: null,
  };
}

/** A new element: lines, activity and warnings of the previous one are dropped; the date stays. */
export function chooseFeature(
  draft: RecordingDraft,
  feature: { id: string; code: string | null },
): RecordingDraft {
  return {
    ...emptyDraft(draft.workDate),
    target: { kind: 'feature', featureId: feature.id },
    label: feature.code ?? '',
  };
}

/** «التخطيط»: no element, so no label to default; the activity is planning already. */
export function choosePlanning(draft: RecordingDraft): RecordingDraft {
  return { ...emptyDraft(draft.workDate), target: { kind: 'planning' }, workType: 'planning' };
}

export function chooseWorkType(draft: RecordingDraft, workType: WorkType): RecordingDraft {
  // Items belong to one work type, so another activity drops the lines of the previous one.
  if (draft.workType === workType) return draft;
  return { ...draft, workType, lines: [], acknowledged: [] };
}

/** ADR-057: a contractor is offered from his registration day on (unknown date: the server decides). */
export const registeredBy = (contractor: Pick<CatalogContractor, 'registeredOn'>, day: string) =>
  contractor.registeredOn === null || contractor.registeredOn <= day;

export const lineKeyOf = (itemId: string, performer: LinePerformer): string =>
  `${itemId}:${performerKeyOf(performer)}`;

/**
 * Company itself first (ADR-083: once per part on a line its contractors split by scope), then the
 * contractors of the line registered by `day`.
 */
export function performersOf(item: CatalogItem, day: string): LinePerformer[] {
  return [
    ...ownCrewPerformers(item.contractors),
    ...item.contractors
      .filter((contractor) => registeredBy(contractor, day))
      .map((contractor): LinePerformer => ({
        kind: 'contractor',
        contractorLineId: contractor.contractorLineId,
      })),
  ];
}

/** The performer a new row of `item` starts with: the first one not used on it yet; null = all used. */
export function nextPerformer(
  draft: Pick<RecordingDraft, 'lines'>,
  item: CatalogItem,
  day: string,
): LinePerformer | null {
  const used = new Set(draft.lines.filter((l) => l.itemId === item.id).map((l) => l.key));
  return (
    performersOf(item, day).find((performer) => !used.has(lineKeyOf(item.id, performer))) ?? null
  );
}

export function addLine(
  draft: RecordingDraft,
  item: CatalogItem,
  performer: LinePerformer,
): RecordingDraft {
  const key = lineKeyOf(item.id, performer);
  if (draft.lines.some((line) => line.key === key)) return draft;
  const line: DraftLine = {
    key,
    itemId: item.id,
    performer,
    quantity: '',
    dimensions: NO_DIMENSIONS,
    materials: [],
  };
  return { ...draft, lines: [...draft.lines, line], acknowledged: [] };
}

export function removeLine(draft: RecordingDraft, key: string): RecordingDraft {
  return { ...draft, lines: draft.lines.filter((line) => line.key !== key), acknowledged: [] };
}

/** Another performer for a row; refused (unchanged) when that performer is already on the item. */
export function setPerformer(
  draft: RecordingDraft,
  key: string,
  performer: LinePerformer,
): RecordingDraft {
  const line = draft.lines.find((entry) => entry.key === key);
  if (!line) return draft;
  const nextKey = lineKeyOf(line.itemId, performer);
  if (nextKey !== key && draft.lines.some((entry) => entry.key === nextKey)) return draft;
  return patchLine(draft, key, { key: nextKey, performer });
}

export function patchLine(
  draft: RecordingDraft,
  key: string,
  patch: Partial<DraftLine>,
): RecordingDraft {
  return {
    ...draft,
    lines: draft.lines.map((line) => (line.key === key ? { ...line, ...patch } : line)),
    acknowledged: [],
  };
}

/** The typed texts as dimensions, or null while any is empty, malformed, zero or over 4 decimals. */
export function parseDimensions(texts: DimensionTexts): LineDimensions | null {
  const lengthM = parseQuantity(texts.lengthM);
  const widthM = parseQuantity(texts.widthM);
  const depthM = parseQuantity(texts.depthM);
  if (lengthM === null || widthM === null || depthM === null) return null;
  const parsed = LineDimensionsSchema.safeParse({ lengthM, widthM, depthM });
  return parsed.success ? parsed.data : null;
}

/** What a line comes to, as exact text; null while it is not valid (a volume of 0 included). */
export interface ResolvedLine {
  quantity: string | null;
  dimensions: LineDimensions | null;
}

export function resolveLine(line: DraftLine, item: CatalogItem | undefined): ResolvedLine {
  if (item?.needsDimensions) {
    const dimensions = parseDimensions(line.dimensions);
    const volume = dimensions ? volumeOf(dimensions) : null;
    return { quantity: volume ? parseQuantity(volume) : null, dimensions };
  }
  return { quantity: parseQuantity(line.quantity), dimensions: null };
}

/**
 * ADR-057: pick the work date: today or earlier, never later (a later day is brought back to
 * today). Lines of contractors not yet registered on that day are dropped, since they are no
 * longer offered; `dropped` counts them so the user is told.
 */
export function setWorkDate(
  draft: RecordingDraft,
  day: string,
  today: string,
  catalog: readonly CatalogItem[],
): { draft: RecordingDraft; dropped: number } {
  const picked = day >= today ? null : day;
  const effective = picked ?? today;
  const lines = draft.lines.filter((line) => {
    if (line.performer.kind !== 'contractor') return true;
    const lineId = line.performer.contractorLineId;
    const contractor = catalog
      .find((item) => item.id === line.itemId)
      ?.contractors.find((candidate) => candidate.contractorLineId === lineId);
    return !contractor || registeredBy(contractor, effective);
  });
  return {
    draft: { ...draft, workDate: picked, lines, acknowledged: [] },
    dropped: draft.lines.length - lines.length,
  };
}

export const workDateOf = (draft: Pick<RecordingDraft, 'workDate'>, today: string): string =>
  draft.workDate ?? today;

/** Typed or picked: only a real calendar day of the form YYYY-MM-DD counts. */
export function isCalendarDay(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

/** True when the form holds anything worth warning about before the page is left. */
export function isDraftDirty(draft: RecordingDraft, photoCount: number): boolean {
  return draft.lines.length > 0 || photoCount > 0 || draft.note.trim() !== '';
}
