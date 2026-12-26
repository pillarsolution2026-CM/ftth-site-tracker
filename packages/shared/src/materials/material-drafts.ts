import { z } from 'zod';
import { DECIMAL4_PATTERN, normalizeDecimalInput } from '../common/decimal.js';
import type { MaterialKind } from './material-rules.js';
import {
  BLOWING_MAIN_GROUP,
  CorrectedMaterialsSchema,
  LINE_MATERIAL_PROBLEMS,
  cableMismatch,
  detailProblem,
  drumLength,
  drumMismatch,
  lineMaterialsProblem,
  materialDetailRule,
  type CorrectedMaterials,
  type InstalledMaterial,
  type LineMaterialProblem,
  type LineMaterialRefusal,
  type MaterialDetailKey,
  type MaterialDetailRule,
  type MaterialDetails,
  type OfferedMaterial,
} from './installed-materials.js';

/**
 * The materials of ONE works line as the supervisor types them, the same on the phone and on the
 * web (ADR-066: one system, two screens). Texts only, converted when sent; the checks are the
 * shared ones the server runs (`lineMaterialsProblem`). Messages are i18n keys of
 * `installedMaterials.*`, filled by each screen.
 */

// ---------- messages ----------

export type MaterialMessageKey =
  | `installedMaterials.problem.${
      | 'quantityRequired'
      | 'quantityInvalid'
      | 'drumInvalid'
      | 'drumBoth'
      | 'bundleNoInvalid'
      | 'required'
      | 'notAllowed'}`
  | 'installedMaterials.live.drumMismatch'
  | `installedMaterials.field.${'drumStart' | 'bundleNo' | 'tubeColour' | 'address'}`
  | `installedMaterials.detail.${'required' | 'not_allowed'}`
  | `installedMaterials.conflict.${LineMaterialProblem}`;

/** A translated message still to be filled: key and its parameters. */
export interface MaterialMessage {
  key: MaterialMessageKey;
  params?: Record<string, string | number>;
  /** Parameters that are messages themselves (translated first). */
  nested?: Record<string, MaterialMessage>;
}

// ---------- drafts (what the supervisor types) ----------

export type DraftField =
  | 'quantity'
  | 'drumStart'
  | 'drumEnd'
  | 'bundleNo'
  | 'tubeColour'
  | 'address'
  /** A problem of the material as a whole (no field of its own). */
  | 'line';

/** One material of a works line as typed: texts, converted only when sent. */
export interface MaterialDraft {
  /** Local key: the id of a recorded material, `new-n` for a new one. */
  key: string;
  /** Null = a new material. */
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
}

let newCounter = 0;

/** A recorded material as the web reads it, or as the phone pulls it (ADR-071). */
export type RecordedMaterialFacts = Pick<
  InstalledMaterial,
  'id' | 'name' | 'unit' | 'kind' | 'main' | 'quantity' | 'details'
>;

export function draftOfMaterial(material: RecordedMaterialFacts): MaterialDraft {
  return {
    key: material.id,
    id: material.id,
    name: material.name,
    unit: material.unit,
    kind: material.kind,
    main: material.main,
    quantity: material.quantity,
    drumStart: material.details.drumStart ?? '',
    drumEnd: material.details.drumEnd ?? '',
    bundleNo: material.details.bundleNo === null ? '' : String(material.details.bundleNo),
    tubeColour: material.details.tubeColour ?? '',
    address: material.details.address ?? '',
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
  };
}

export const draftsOfMaterials = (materials: readonly RecordedMaterialFacts[]): MaterialDraft[] =>
  materials.map(draftOfMaterial);

/** The works line the materials belong to: its main group and its (typed) quantity, when valid. */
export interface MaterialsLine {
  main: string | null;
  /** The line's quantity as it should be; null while it is not a valid number. */
  quantity: string | null;
  /** ADR-084: the line installs a box, so a box material is required (`needsBoxMaterial`). */
  needsBox?: boolean;
}

const POSITIVE4 = (value: string): boolean =>
  DECIMAL4_PATTERN.test(value) && !/^0(\.0+)?$/.test(value);

/** The line quantity as valid positive text, or null. */
export function lineQuantityOf(typed: string): string | null {
  const text = normalizeDecimalInput(typed);
  return POSITIVE4(text) ? text : null;
}

/**
 * The first cable (blown) material of a blowing line starts with the line's quantity (the total
 * must match it exactly); once there is another cable material nothing is guessed.
 */
export function prefillQuantity(
  offered: OfferedMaterial,
  line: MaterialsLine,
  drafts: readonly MaterialDraft[],
): string {
  if (offered.state.kind !== 'abf' || line.main !== BLOWING_MAIN_GROUP) return '';
  if (drafts.some((draft) => draft.kind === 'abf')) return '';
  return line.quantity ?? '';
}

// ---------- checks of a draft ----------

export interface DraftProblem {
  field: DraftField;
  message: MaterialMessage;
  /** Shown only after a save was tried (a field still being filled in is not an error yet). */
  onSave: boolean;
}

export const DETAIL_FIELD_LABEL: Record<MaterialDetailKey, MaterialMessageKey> = {
  drum: 'installedMaterials.field.drumStart',
  bundleNo: 'installedMaterials.field.bundleNo',
  tubeColour: 'installedMaterials.field.tubeColour',
  address: 'installedMaterials.field.address',
};

const detailField = (key: MaterialDetailKey): DraftField => (key === 'drum' ? 'drumStart' : key);

export function ruleOf(
  draft: Pick<MaterialDraft, 'kind'>,
  hasCabinet: boolean,
): MaterialDetailRule {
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
  const add = (
    field: DraftField,
    key: MaterialMessageKey,
    onSave = false,
    params?: MaterialMessage['params'],
  ) => problems.push({ field, message: params ? { key, params } : { key }, onSave });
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

/** True when any draft has a problem that blocks sending (also the ones shown only after a try). */
export const hasDraftProblems = (drafts: readonly MaterialDraft[], hasCabinet: boolean): boolean =>
  drafts.some((draft) => checkDraft(draft, hasCabinet).length > 0);

// ---------- the check of the whole line (same shared function as the server) ----------

/** The drafts as `lineMaterialsProblem` takes them; null while a number in one is not valid yet. */
function recordedOf(drafts: readonly MaterialDraft[]) {
  const recorded = [];
  for (const draft of drafts) {
    const details = detailsOf(draft);
    const { quantity } = numbersOf(draft);
    if (details === null || !POSITIVE4(quantity)) return null;
    recorded.push({ name: draft.name, quantity, details, kind: draft.kind });
  }
  return recorded;
}

/**
 * What the server would refuse for these materials against the line: the drum, the cable against
 * the blowing quantity, a detail, a box installed without its box material (ADR-084). Null while a
 * number is still not valid (the draft shows it).
 */
export function lineProblemOf(
  line: MaterialsLine,
  drafts: readonly MaterialDraft[],
  hasCabinet: boolean,
): MaterialFailure | null {
  const recorded = recordedOf(drafts);
  if (recorded === null || line.quantity === null) return null;
  const refusal = lineMaterialsProblem(
    { main: line.main, quantity: line.quantity, hasCabinet, needsBox: line.needsBox === true },
    recorded,
    (material) => material.kind,
  );
  return refusal === null ? null : failureOfRefusal(refusal);
}

/**
 * Every problem of the line's materials that their own fields do not show, all at once (user test
 * item 39: they came one at a time, and the cable one hid behind a drum difference): a material
 * not offered, the blown cable against the blowing line, a box line without its box (ADR-084).
 * The details and the drum are each material's own (`checkDraft`). The save still waits for
 * `lineProblemOf`, the server's check.
 */
export function lineProblemsOf(
  line: MaterialsLine,
  drafts: readonly MaterialDraft[],
): MaterialFailure[] {
  if (line.quantity === null) return [];
  const problems: MaterialFailure[] = [];
  drafts.forEach((draft, index) => {
    if (draft.kind === null) {
      problems.push(failureOfProblem('MATERIAL_NOT_OFFERED', { index, name: draft.name }));
    }
  });
  const cables = drafts.filter((draft) => draft.kind === 'abf');
  const typed = cables.map((draft) => numbersOf(draft).quantity);
  if (typed.every((quantity) => POSITIVE4(quantity))) {
    const cable = cableMismatch(
      { main: line.main, quantity: line.quantity },
      typed.map((quantity) => ({
        kind: 'abf' as const,
        quantity,
        details: { drumStart: null, drumEnd: null },
      })),
    );
    if (cable !== null) problems.push(failureOfProblem('CABLE_MISMATCH', cable));
  }
  if (line.needsBox === true && !drafts.some((draft) => draft.kind === 'box')) {
    problems.push(failureOfProblem('BOX_MATERIAL_REQUIRED', {}));
  }
  return problems;
}

// ---------- the request ----------

export type BuiltMaterials = { ok: true; materials: CorrectedMaterials } | { ok: false };

/** The materials as they should be (ids kept; one left out is removed). */
export function buildMaterials(
  drafts: readonly MaterialDraft[],
  hasCabinet: boolean,
): BuiltMaterials {
  if (hasDraftProblems(drafts, hasCabinet)) return { ok: false };
  const parsed = CorrectedMaterialsSchema.safeParse(
    drafts.map((draft) => ({
      id: draft.id,
      name: draft.name,
      quantity: numbersOf(draft).quantity,
      details: detailsOf(draft),
    })),
  );
  return parsed.success ? { ok: true, materials: parsed.data } : { ok: false };
}

// ---------- refusals of the materials of a line (server or live) ----------

const PROBLEMS = new Set<string>(LINE_MATERIAL_PROBLEMS);

export function isLineMaterialProblem(value: string | null): value is LineMaterialProblem {
  return value !== null && PROBLEMS.has(value);
}

/** Where a refused materials check belongs and what it says. */
export interface MaterialFailure {
  problem: LineMaterialProblem;
  message: MaterialMessage;
  /** 0-based position among the line's materials; null = the line as a whole. */
  index: number | null;
  field: DraftField;
  /** The line a refusal names (an approval of several lines), when the server says. */
  target: { updateId: string; lineNo: number } | null;
}

const Text = z.union([z.string(), z.number()]).transform(String).optional();
const RefusalDetailsSchema = z.object({
  index: Text,
  key: z.enum(['drum', 'bundleNo', 'tubeColour', 'address']).optional(),
  problem: z.enum(['required', 'not_allowed']).optional(),
  name: Text,
  drumLength: Text,
  quantity: Text,
  materials: Text,
  works: Text,
  minimum: Text,
  recorded: Text,
  updateId: Text,
  lineNo: Text,
});

const dash = (value: string | undefined): string => value ?? '—';

export function failureOfProblem(
  problem: LineMaterialProblem,
  rawDetails: unknown,
): MaterialFailure {
  const parsed = RefusalDetailsSchema.safeParse(rawDetails ?? {});
  const d = parsed.success ? parsed.data : {};
  const indexNumber = d.index === undefined ? NaN : Number(d.index);
  const index = Number.isInteger(indexNumber) && indexNumber >= 0 ? indexNumber : null;
  const lineNo = d.lineNo === undefined ? NaN : Number(d.lineNo);
  const target =
    d.updateId !== undefined && Number.isInteger(lineNo) && lineNo > 0
      ? { updateId: d.updateId, lineNo }
      : null;
  const key = `installedMaterials.conflict.${problem}` as const;
  const base = { problem, index, target, field: 'line' as DraftField };
  switch (problem) {
    case 'MATERIAL_NOT_OFFERED':
      return { ...base, message: { key, params: { name: dash(d.name) } } };
    case 'MATERIAL_DETAIL_INVALID': {
      const detail = d.key ?? 'drum';
      const required = (d.problem ?? 'not_allowed') === 'required';
      return {
        ...base,
        field: required ? detailField(detail) : 'line',
        message: {
          key,
          nested: {
            detail: {
              key: required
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
    case 'BOX_MATERIAL_REQUIRED':
      return { ...base, message: { key } };
  }
}

export const failureOfRefusal = (refusal: LineMaterialRefusal): MaterialFailure =>
  failureOfProblem(refusal.problem, refusal.details);
