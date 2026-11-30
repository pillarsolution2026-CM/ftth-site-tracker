import { z } from 'zod';
import type { MessageKey } from '@ftth/i18n';
import {
  DECIMAL4_PATTERN,
  MATERIAL_CONFLICT_REASONS,
  SaveUpdateMaterialsRequestSchema,
  cableMismatch,
  detailProblem,
  drumLength,
  drumMismatch,
  materialDetailRule,
  missingPatchCords,
  sumQuantities,
  type InstalledMaterial,
  type LineReviewDecision,
  type LineReviewStatus,
  type MaterialConflictReason,
  type MaterialDetailKey,
  type MaterialDetails,
  type MaterialKind,
  type OfferedMaterial,
  type ReviewUpdateMaterialsRequest,
  type SaveUpdateMaterialsRequest,
  type UpdateMaterialsResponse,
} from '@ftth/shared';
import { ApiClientError, errorCodeOf, errorReasonOf } from '@/shared/api/bff-client';
import { compareDecimals, normalizeDecimalInput, subtractDecimals } from '@/shared/lib/decimal';

/** A translated message still to be filled: key and its parameters. */
export interface Message {
  key: MessageKey;
  params?: Record<string, string | number>;
  /** Parameters that are messages themselves (translated first). */
  nested?: Record<string, Message>;
}

// ---------- status ----------

export const isEditableStatus = (status: LineReviewStatus): boolean =>
  status === 'pending' || status === 'returned';

/** Pending and returned lines are the ones the supervisor may still edit. */
export const isEditableLine = (line: InstalledMaterial): boolean => isEditableStatus(line.status);

/** Line decisions that are still open to the reviewer (the same one again is refused). */
export function availableDecisions(status: LineReviewStatus): LineReviewDecision[] {
  const current: LineReviewDecision | null =
    status === 'approved'
      ? 'approve'
      : status === 'rejected'
        ? 'reject'
        : status === 'returned'
          ? 'return'
          : null;
  return (['approve', 'reject', 'return'] as const).filter((decision) => decision !== current);
}

/** Reject and return need a reason; so does changing a decision in force, also to approve. */
export function reasonNeeded(decision: LineReviewDecision, status: LineReviewStatus): boolean {
  return decision !== 'approve' || status !== 'pending';
}

export function approveAllRequest(
  data: Pick<UpdateMaterialsResponse, 'version' | 'lines'>,
): ReviewUpdateMaterialsRequest | null {
  const pending = data.lines.filter((line) => line.status === 'pending' && !line.inCertificate);
  if (pending.length === 0) return null;
  return {
    expectedVersion: data.version,
    decisions: pending.map((line) => ({ id: line.id, decision: 'approve', reason: null })),
  };
}

export function decisionRequest(
  version: number,
  line: InstalledMaterial,
  decision: LineReviewDecision,
  reason: string,
): ReviewUpdateMaterialsRequest {
  const text = reason.trim();
  return {
    expectedVersion: version,
    decisions: [{ id: line.id, decision, reason: text === '' ? null : text }],
  };
}

// ---------- drafts (what the supervisor types) ----------

export type DraftField =
  | 'quantity'
  | 'drumStart'
  | 'drumEnd'
  | 'bundleNo'
  | 'tubeColour'
  | 'address'
  /** A problem of the line as a whole (no field of its own). */
  | 'line';

export interface MaterialDraft {
  /** Local key: the line id of a recorded line, `new-n` for a new one. */
  key: string;
  id: string | null;
  name: string;
  unit: string;
  kind: MaterialKind | null;
  main: string;
  quantity: string;
  drumStart: string;
  drumEnd: string;
  bundleNo: string;
  tubeColour: string;
  address: string;
  /** Taken out by the supervisor: not sent. */
  removed: boolean;
  /** The server no longer lets it be edited (someone decided on it): kept until he removes it. */
  stale: boolean;
}

let newCounter = 0;

export function draftOfLine(line: InstalledMaterial): MaterialDraft {
  return {
    key: line.id,
    id: line.id,
    name: line.name,
    unit: line.unit,
    kind: line.kind,
    main: line.main,
    quantity: line.quantity,
    drumStart: line.details.drumStart ?? '',
    drumEnd: line.details.drumEnd ?? '',
    bundleNo: line.details.bundleNo === null ? '' : String(line.details.bundleNo),
    tubeColour: line.details.tubeColour ?? '',
    address: line.details.address ?? '',
    removed: false,
    stale: false,
  };
}

export function draftOfOffered(offered: OfferedMaterial, quantity: string): MaterialDraft {
  newCounter += 1;
  return {
    key: `new-${newCounter}`,
    id: null,
    name: offered.name,
    unit: offered.unit,
    kind: offered.state.kind,
    main: offered.state.main ?? '',
    quantity,
    drumStart: '',
    drumEnd: '',
    bundleNo: '',
    tubeColour: '',
    address: '',
    removed: false,
    stale: false,
  };
}

export const editableDrafts = (lines: readonly InstalledMaterial[]): MaterialDraft[] =>
  lines.filter(isEditableLine).map(draftOfLine);

export const activeDrafts = (drafts: readonly MaterialDraft[]): MaterialDraft[] =>
  drafts.filter((draft) => !draft.removed);

/**
 * The first cable line of an update starts with the blown length of its works lines; once there
 * is another cable line (a draft, or one already decided) nothing is guessed.
 */
export function prefillQuantity(
  offered: OfferedMaterial,
  data: Pick<UpdateMaterialsResponse, 'lines' | 'blowingQuantity'>,
  drafts: readonly MaterialDraft[],
): string {
  if (offered.state.kind !== 'abf') return '';
  const others =
    activeDrafts(drafts).some((draft) => draft.kind === 'abf') ||
    data.lines.some((line) => line.kind === 'abf' && !isEditableLine(line));
  if (others || compareDecimals(data.blowingQuantity, '0') <= 0) return '';
  return data.blowingQuantity;
}

/**
 * After the latest version is loaded the typed values stay: a draft whose line is no longer
 * editable is marked (never dropped silently), and a line that became editable (QC returned it)
 * joins the list so saving does not remove it.
 */
export function rebaseDrafts(
  drafts: readonly MaterialDraft[],
  lines: readonly InstalledMaterial[],
): MaterialDraft[] {
  const editable = new Map(lines.filter(isEditableLine).map((line) => [line.id, line]));
  const known = new Set(drafts.flatMap((draft) => (draft.id === null ? [] : [draft.id])));
  const kept = drafts.map((draft) =>
    draft.id !== null && !editable.has(draft.id) ? { ...draft, stale: true } : draft,
  );
  const added = [...editable.values()].filter((line) => !known.has(line.id)).map(draftOfLine);
  return [...kept, ...added];
}

// ---------- checks of a draft ----------

const POSITIVE4 = (value: string): boolean =>
  DECIMAL4_PATTERN.test(value) && !/^0(\.0+)?$/.test(value);

export interface DraftProblem {
  field: DraftField;
  message: Message;
  /** Shown only after a save was tried (a field still being filled in is not an error yet). */
  onSave: boolean;
}

export const DETAIL_FIELD_LABEL: Record<MaterialDetailKey, MessageKey> = {
  drum: 'installedMaterials.field.drumStart',
  bundleNo: 'installedMaterials.field.bundleNo',
  tubeColour: 'installedMaterials.field.tubeColour',
  address: 'installedMaterials.field.address',
};

const detailField = (key: MaterialDetailKey): DraftField => (key === 'drum' ? 'drumStart' : key);

export function ruleOf(draft: Pick<MaterialDraft, 'kind'>, hasCabinet: boolean) {
  return materialDetailRule(draft.kind, hasCabinet);
}

/** Normalised numeric text of the draft (Arabic digits → Latin, one dot). */
export function numbersOf(draft: MaterialDraft) {
  return {
    quantity: normalizeDecimalInput(draft.quantity),
    drumStart: normalizeDecimalInput(draft.drumStart),
    drumEnd: normalizeDecimalInput(draft.drumEnd),
    bundleNo: normalizeDecimalInput(draft.bundleNo),
  };
}

/** The details object of a draft, or null while a number in it is not valid. */
function detailsOf(draft: MaterialDraft): MaterialDetails | null {
  const { drumStart, drumEnd, bundleNo } = numbersOf(draft);
  const text = (value: string) => (value.trim() === '' ? null : value.trim());
  if ((drumStart === '') !== (drumEnd === '')) return null;
  if (drumStart !== '' && !(DECIMAL4_PATTERN.test(drumStart) && DECIMAL4_PATTERN.test(drumEnd))) {
    return null;
  }
  if (bundleNo !== '' && !/^[1-9]\d{0,2}$/.test(bundleNo)) return null;
  return {
    drumStart: drumStart === '' ? null : drumStart,
    drumEnd: drumEnd === '' ? null : drumEnd,
    bundleNo: bundleNo === '' ? null : Number(bundleNo),
    tubeColour: text(draft.tubeColour),
    address: text(draft.address),
  };
}

/** The drum length of the typed marks, when both are valid numbers. */
export function drumDifferenceOf(draft: MaterialDraft): string | null {
  const { drumStart, drumEnd } = numbersOf(draft);
  if (!DECIMAL4_PATTERN.test(drumStart) || !DECIMAL4_PATTERN.test(drumEnd)) return null;
  return drumLength(drumStart, drumEnd);
}

export function checkDraft(draft: MaterialDraft, hasCabinet: boolean): DraftProblem[] {
  const problems: DraftProblem[] = [];
  const add = (field: DraftField, key: MessageKey, onSave = false, params?: Message['params']) =>
    problems.push({ field, message: params ? { key, params } : { key }, onSave });
  if (draft.stale) add('line', 'installedMaterials.problem.stale');
  const { quantity, drumStart, drumEnd, bundleNo } = numbersOf(draft);
  if (quantity === '') add('quantity', 'installedMaterials.problem.quantityRequired', true);
  else if (!POSITIVE4(quantity)) add('quantity', 'installedMaterials.problem.quantityInvalid');
  for (const [field, value] of [
    ['drumStart', drumStart],
    ['drumEnd', drumEnd],
  ] as const) {
    if (value !== '' && !DECIMAL4_PATTERN.test(value)) {
      add(field, 'installedMaterials.problem.drumInvalid');
    }
  }
  if ((drumStart === '') !== (drumEnd === '') && problems.every((p) => p.field !== 'drumEnd')) {
    add(drumStart === '' ? 'drumStart' : 'drumEnd', 'installedMaterials.problem.drumBoth', true);
  }
  if (bundleNo !== '' && !/^[1-9]\d{0,2}$/.test(bundleNo)) {
    add('bundleNo', 'installedMaterials.problem.bundleNoInvalid');
  }
  const details = detailsOf(draft);
  if (details !== null) {
    const rule = ruleOf(draft, hasCabinet);
    const found = detailProblem(rule, details);
    if (found) {
      // A detail the kind does not take has no input on screen: the problem belongs to the line.
      add(
        found.problem === 'required' ? detailField(found.key) : 'line',
        found.problem === 'required'
          ? 'installedMaterials.problem.required'
          : 'installedMaterials.problem.notAllowed',
        found.problem === 'required',
      );
    }
    // `detailProblem` names the first one only: every other missing required detail is marked too.
    const given: Record<MaterialDetailKey, boolean> = {
      drum: details.drumStart !== null,
      bundleNo: details.bundleNo !== null,
      tubeColour: details.tubeColour !== null,
      address: details.address !== null,
    };
    for (const key of rule.required) {
      if (!given[key] && key !== found?.key) {
        add(detailField(key), 'installedMaterials.problem.required', true);
      }
    }
    if (POSITIVE4(quantity)) {
      const mismatch = drumMismatch({ kind: draft.kind, quantity, details });
      if (mismatch !== null) {
        add('drumEnd', 'installedMaterials.live.drumMismatch', false, {
          length: mismatch,
          quantity,
        });
      }
    }
  }
  return problems;
}

/** Problems on screen: the live ones always, the "still empty" ones after a save was tried. */
export function visibleProblems(
  draft: MaterialDraft,
  hasCabinet: boolean,
  attempted: boolean,
): DraftProblem[] {
  return checkDraft(draft, hasCabinet).filter((problem) => attempted || !problem.onSave);
}

// ---------- checks of the whole update (live, the server decides) ----------

const asQuantity = (value: string): string => {
  const text = normalizeDecimalInput(value);
  return DECIMAL4_PATTERN.test(text) ? text : '0';
};

/** Blown cable of the update (decided lines that stay + the drafts) against its blowing lines. */
export function cableCheck(
  data: Pick<UpdateMaterialsResponse, 'lines' | 'blowingQuantity'>,
  drafts: readonly MaterialDraft[],
): { materials: string; works: string } | null {
  const staying = data.lines
    .filter((line) => !isEditableLine(line) && line.status !== 'rejected')
    .map((line) => ({ kind: line.kind, quantity: line.quantity, details: line.details }));
  const typed = activeDrafts(drafts).map((draft) => ({
    kind: draft.kind,
    quantity: asQuantity(draft.quantity),
    details: { drumStart: null, drumEnd: null },
  }));
  return cableMismatch([...staying, ...typed], [data.blowingQuantity]);
}

/** The cabinet's patch cords once the typed lines replace the ones saved on this update. */
export function patchCordCheck(
  data: Pick<UpdateMaterialsResponse, 'lines' | 'patchCords'>,
  drafts: readonly MaterialDraft[],
): { minimum: string; recorded: string; missing: string } | null {
  const state = data.patchCords;
  const typed = activeDrafts(drafts).filter((draft) => draft.kind === 'patch_cord');
  if (state === null || typed.length === 0) return null;
  const saved = data.lines.filter((line) => isEditableLine(line) && line.kind === 'patch_cord');
  const without = subtractDecimals(state.recorded, sumQuantities(saved.map((l) => l.quantity)));
  const recorded = sumQuantities([
    compareDecimals(without, '0') < 0 ? '0' : without,
    ...typed.map((draft) => asQuantity(draft.quantity)),
  ]);
  const { minimum, missing } = missingPatchCords({
    splitters: state.minimum,
    boxes: 0,
    recorded,
  });
  return { minimum, recorded, missing };
}

// ---------- the save request ----------

export type BuiltSave =
  { ok: true; request: SaveUpdateMaterialsRequest; sent: MaterialDraft[] } | { ok: false };

/** Every editable line as it should be; a line taken out is left out. */
export function buildSave(
  expectedVersion: number,
  drafts: readonly MaterialDraft[],
  hasCabinet: boolean,
): BuiltSave {
  const sent = activeDrafts(drafts);
  if (sent.some((draft) => checkDraft(draft, hasCabinet).length > 0)) return { ok: false };
  const parsed = SaveUpdateMaterialsRequestSchema.safeParse({
    expectedVersion,
    lines: sent.map((draft) => ({
      id: draft.id,
      name: draft.name,
      quantity: numbersOf(draft).quantity,
      details: detailsOf(draft),
    })),
  });
  return parsed.success ? { ok: true, request: parsed.data, sent } : { ok: false };
}

// ---------- server errors ----------

const Text = z.union([z.string(), z.number()]).transform(String).optional();
const DetailsSchema = z.object({
  index: z.number().int().min(0).optional(),
  key: z.enum(['drum', 'bundleNo', 'tubeColour', 'address']).optional(),
  problem: z.enum(['required', 'not_allowed']).optional(),
  name: Text,
  drumLength: Text,
  quantity: Text,
  materials: Text,
  works: Text,
  minimum: Text,
  recorded: Text,
});

const REASONS = new Set<string>(MATERIAL_CONFLICT_REASONS);

export function isMaterialConflictReason(value: string | null): value is MaterialConflictReason {
  return value !== null && REASONS.has(value);
}

/** What a failed request shows: the message, whether to offer a reload, and where it belongs. */
export interface Failure {
  message: Message;
  reload: boolean;
  /** 0-based position of the line in the request, when the server names one. */
  index: number | null;
  field: DraftField;
}

const dash = (value: string | undefined): string => value ?? '—';

export function failureOf(error: unknown): Failure {
  const reason = errorReasonOf(error);
  if (
    !(error instanceof ApiClientError) ||
    error.code !== 'CONFLICT' ||
    !isMaterialConflictReason(reason)
  ) {
    return {
      message: { key: `errors.${errorCodeOf(error)}` },
      reload: false,
      index: null,
      field: 'line',
    };
  }
  const parsed = DetailsSchema.safeParse(error.details);
  const d = parsed.success ? parsed.data : {};
  const index = d.index ?? null;
  const base = { reload: false, index, field: 'line' as DraftField };
  const key = `installedMaterials.conflict.${reason}` as const;
  switch (reason) {
    case 'MATERIALS_CHANGED':
      return { ...base, message: { key }, reload: true };
    case 'MATERIAL_NOT_OFFERED':
      return { ...base, message: { key, params: { name: dash(d.name) } } };
    case 'DETAIL_INVALID': {
      const detail = d.key ?? 'drum';
      const problem = d.problem ?? 'not_allowed';
      return {
        ...base,
        field: problem === 'required' ? detailField(detail) : 'line',
        message: {
          key,
          nested: {
            detail: {
              key:
                problem === 'required'
                  ? 'installedMaterials.detail.required'
                  : 'installedMaterials.detail.not_allowed',
              nested: { field: { key: DETAIL_FIELD_LABEL[detail] } },
            },
          },
        },
      };
    }
    case 'DRUM_MISMATCH':
      return {
        ...base,
        field: 'drumEnd',
        message: { key, params: { drumLength: dash(d.drumLength), quantity: dash(d.quantity) } },
      };
    case 'CABLE_MISMATCH':
      return {
        ...base,
        message: { key, params: { materials: dash(d.materials), works: dash(d.works) } },
      };
    case 'PATCH_CORDS_BELOW_MIN':
      return {
        ...base,
        message: { key, params: { minimum: dash(d.minimum), recorded: dash(d.recorded) } },
      };
    default:
      return { ...base, message: { key } };
  }
}

type Translate = (key: MessageKey, params?: Record<string, string | number>) => string;

/** Fills a message, translating the parameters that are messages themselves first. */
export function renderMessage(t: Translate, message: Message): string {
  const nested = Object.fromEntries(
    Object.entries(message.nested ?? {}).map(([name, inner]) => [name, renderMessage(t, inner)]),
  );
  return t(message.key, { ...message.params, ...nested });
}
