import { z } from 'zod';
import { Decimal4StringSchema, DecimalStringSchema } from '../common/decimal.js';
import { groupTextKey } from '../contracts/item-groups.js';
import {
  MaterialKindSchema,
  MaterialSpecsSchema,
  MaterialStateSchema,
  type MaterialKind,
  type MaterialState,
} from './material-rules.js';
import { MaterialNameSchema } from './materials.schemas.js';

/**
 * Installed materials (ADR-065, ADR-066). A works line and its materials are ONE recording, made
 * the same way on the phone and on the web (owner 2026-11-30: one system, two screens):
 *
 * - The materials of a line go with it in the recording operation (`UpdateLineInput.materials`).
 * - Offered under a line: the contract's list (its own sheet, else the base list) of the line's
 *   works main group; a splitter / patch cord also needs its place (cabinet or box element).
 * - A material has no review of its own: it is accepted, rejected, returned and taken by a
 *   certificate with its line. It is changed only while the line is RETURNED, together with the
 *   line's quantity (`CorrectReturnedLineRequest.materials`).
 * - It keeps the name, unit, kind, specs and main group it was recorded with; a change is a new
 *   version. A line with no material is accepted (the reviewer sees a warning).
 */

/** Material lines of one works line. */
export const INSTALLED_MATERIALS_MAX = 50;
export const BUNDLE_NO_MAX = 999;

/** Works main group of cable blowing (ADR-048 name exactly). */
export const BLOWING_MAIN_GROUP = 'أعمال الدفع الهوائي';
/** Works main group of a box (ADR-048 name exactly). */
export const BOX_MAIN_GROUP = 'BOX';

const DRUM_KINDS: readonly MaterialKind[] = ['abf', 'fiber_cable', 'bundle', 'single_microduct'];
const BUNDLE_KINDS: readonly MaterialKind[] = ['bundle', 'single_microduct'];
const ADDRESS_KINDS: readonly MaterialKind[] = ['box', 'cabinet'];

export type MaterialDetailKey = 'drum' | 'bundleNo' | 'tubeColour' | 'address';
export interface MaterialDetailRule {
  allowed: readonly MaterialDetailKey[];
  required: readonly MaterialDetailKey[];
}

/**
 * The details a line takes (owner 2026-11-28): drum start / end (cable and bundle) and address
 * (box, cabinet) are optional. The bundle number counts among the CABINET's bundles, so a bundle
 * needs it only on an element of a cabinet; a box takes its bundle number and tube colour.
 */
export function materialDetailRule(
  kind: MaterialKind | null,
  hasCabinet: boolean,
): MaterialDetailRule {
  if (kind === null) return { allowed: [], required: [] };
  const allowed: MaterialDetailKey[] = [];
  const required: MaterialDetailKey[] = [];
  if (DRUM_KINDS.includes(kind)) allowed.push('drum');
  if (BUNDLE_KINDS.includes(kind)) {
    allowed.push('bundleNo');
    if (hasCabinet) required.push('bundleNo');
  }
  if (kind === 'box') {
    allowed.push('bundleNo', 'tubeColour');
    required.push('bundleNo', 'tubeColour');
  }
  if (ADDRESS_KINDS.includes(kind)) allowed.push('address');
  return { allowed, required };
}

const detailText = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((text) => !/[\p{Cc}‪-‮⁦-⁩]/u.test(text), 'Invalid character');

export const MaterialDetailsSchema = z
  .strictObject({
    /** Metre marks printed on the drum; it may count up or down. Both or neither. */
    drumStart: Decimal4StringSchema.nullable().default(null),
    drumEnd: Decimal4StringSchema.nullable().default(null),
    bundleNo: z.number().int().min(1).max(BUNDLE_NO_MAX).nullable().default(null),
    tubeColour: detailText(60).nullable().default(null),
    address: detailText(300).nullable().default(null),
  })
  .refine((d) => (d.drumStart === null) === (d.drumEnd === null), {
    message: 'Drum start and end go together',
    path: ['drumEnd'],
  });
export type MaterialDetails = z.infer<typeof MaterialDetailsSchema>;

/** The first detail that does not fit the line, or null. */
export function detailProblem(
  rule: MaterialDetailRule,
  details: MaterialDetails,
): { key: MaterialDetailKey; problem: 'required' | 'not_allowed' } | null {
  const given: Record<MaterialDetailKey, boolean> = {
    drum: details.drumStart !== null,
    bundleNo: details.bundleNo !== null,
    tubeColour: details.tubeColour !== null,
    address: details.address !== null,
  };
  for (const key of Object.keys(given) as MaterialDetailKey[]) {
    if (!given[key] && rule.required.includes(key)) return { key, problem: 'required' };
    if (given[key] && !rule.allowed.includes(key)) return { key, problem: 'not_allowed' };
  }
  return null;
}

// ---------- exact quantities (4 decimals, never floats) ----------

const scaled = (value: string): bigint => {
  const [int = '0', frac = ''] = value.split('.');
  return BigInt(`${int}${frac.slice(0, 4).padEnd(4, '0')}`);
};
const text4 = (value: bigint): string => {
  const digits = value.toString().padStart(5, '0');
  const frac = digits.slice(-4).replace(/0+$/, '');
  return frac === '' ? digits.slice(0, -4) : `${digits.slice(0, -4)}.${frac}`;
};

/** Sum of non-negative decimal strings, exact. */
export const sumQuantities = (values: readonly string[]): string =>
  text4(values.reduce((sum, value) => sum + scaled(value), 0n));

/** |end − start|. */
export const drumLength = (start: string, end: string): string => {
  const diff = scaled(end) - scaled(start);
  return text4(diff < 0n ? -diff : diff);
};

const PositiveDecimal4 = Decimal4StringSchema.refine(
  (value) => !/^0(\.0+)?$/.test(value),
  'Must be > 0',
);

// ---------- checks (owner 2026-11-27 / 28: no tolerance, refused until corrected) ----------

export interface CheckedMaterial {
  kind: MaterialKind | null;
  quantity: string;
  details: Pick<MaterialDetails, 'drumStart' | 'drumEnd'>;
}

/** The drum difference when it is entered and is not the line's quantity, else null. */
export function drumMismatch(line: CheckedMaterial): string | null {
  const { drumStart, drumEnd } = line.details;
  if (drumStart === null || drumEnd === null) return null;
  const length = drumLength(drumStart, drumEnd);
  return scaled(length) === scaled(line.quantity) ? null : length;
}

/**
 * Blown cable (kind `abf`, all capacities together) against the quantity of ITS blowing works
 * line. Null when they match, when the line is not a blowing line, or no blown cable is recorded.
 */
export function cableMismatch(
  line: { main: string | null; quantity: string },
  materials: readonly CheckedMaterial[],
): { materials: string; works: string } | null {
  const cables = materials.filter((material) => material.kind === 'abf');
  if (line.main !== BLOWING_MAIN_GROUP || cables.length === 0) return null;
  const cable = sumQuantities(cables.map((material) => material.quantity));
  return scaled(cable) === scaled(line.quantity)
    ? null
    : { materials: cable, works: text4(scaled(line.quantity)) };
}

/**
 * Patch cords of one cabinet, cumulative over every update on it and on its boxes (rejected out).
 * Minimum = one per LGX input + one per used LGX output (a box with a BOX work line). More is fine.
 */
export interface PatchCordTotals {
  /** Sum of `cabinet_splitter` quantities. */
  splitters: string;
  /** Distinct boxes with a BOX work line that is not rejected. */
  boxes: number;
  /** Sum of `patch_cord` quantities. */
  recorded: string;
}
export function missingPatchCords(totals: PatchCordTotals): { minimum: string; missing: string } {
  const minimum = scaled(totals.splitters) + BigInt(totals.boxes) * 10_000n;
  const missing = minimum - scaled(totals.recorded);
  return { minimum: text4(minimum), missing: text4(missing > 0n ? missing : 0n) };
}

// ---------- API ----------

const IsoSchema = z.iso.datetime({ offset: true });

export const InstalledMaterialVersionSchema = z.object({
  versionNo: z.number().int().min(1),
  quantity: DecimalStringSchema,
  details: MaterialDetailsSchema,
  /** True = the supervisor took the material out (it no longer counts). */
  removed: z.boolean(),
  savedByName: z.string(),
  savedAt: IsoSchema,
});

/** A material of a works line. Its review state is the line's. */
export const InstalledMaterialSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  unit: z.string(),
  kind: MaterialKindSchema,
  specs: MaterialSpecsSchema,
  main: z.string(),
  /** In force: the last version. */
  quantity: DecimalStringSchema,
  details: MaterialDetailsSchema,
  versions: z.array(InstalledMaterialVersionSchema),
});
export type InstalledMaterial = z.infer<typeof InstalledMaterialSchema>;

export const OfferedMaterialSchema = z.object({
  name: z.string(),
  unit: z.string(),
  state: MaterialStateSchema,
});
export type OfferedMaterial = z.infer<typeof OfferedMaterialSchema>;

// ---------- a cable by the capacity of its works line (ADR-095, owner 2026-12-26) ----------

/** The fibre counts a works line takes, both ends included. */
export interface CoreRange {
  min: number;
  max: number;
}

/** Kinds offered by their fibre count: only a cable inside its line's capacity. */
const CABLE_KINDS: readonly MaterialKind[] = ['abf', 'fiber_cable'];
/** A capacity is read from a description only when it speaks of one («سعات», «فرعة», cores). */
const CAPACITY_WORD = /سعه|سعات|فرعه|فرعات|فرع|cores?|fibers?/;
const N = '(\\d{1,5})';
const TO = '(?:الي|لحد|حتي|to)';
const ABOVE = new RegExp(`(?:اكبر من|more than)\\s*${N}\\s*(?:فرعه)?\\s*${TO}\\s*${N}`);
const FROM_TO = new RegExp(`(?:^|\\s)(?:من|from)\\s*${N}\\s*(?:فرعه)?\\s*${TO}\\s*${N}`);
const UP_TO = new RegExp(`(?:^|\\s)(?:لحد|حتي|up to)\\s*${N}`);

function coreRangeOfText(text: string | null | undefined, needsWord: boolean): CoreRange | null {
  const key = groupTextKey(text);
  if (needsWord && !CAPACITY_WORD.test(key)) return null;
  const range = (min: number, max: number) => (min <= max ? { min, max } : null);
  const above = ABOVE.exec(key);
  if (above) return range(Number(above[1]) + 1, Number(above[2]));
  const fromTo = FROM_TO.exec(key);
  if (fromTo) return range(Number(fromTo[1]), Number(fromTo[2]));
  const upTo = UP_TO.exec(key);
  return upTo ? range(1, Number(upTo[1])) : null;
}

/**
 * The capacity a works line names: in its description («من 2 الي 12», «أكبر من 12 الي 288»),
 * else in its sub group («لحد 12 فرعة»). Null = the line names none.
 */
export function coreRangeOfLine(line: {
  description: string | null;
  group?: { sub: string | null } | null;
}): CoreRange | null {
  // A sub group of the blowing works is a capacity by itself («أكبر من 12 لحد 288», ADR-048).
  return coreRangeOfText(line.description, true) ?? coreRangeOfText(line.group?.sub ?? null, false);
}

/** A cable outside the line's capacity is not offered; every other material is. */
function fitsCapacity(state: MaterialState, cores: CoreRange | null): boolean {
  if (cores === null || state.kind === null || !CABLE_KINDS.includes(state.kind)) return true;
  const count = Number(state.specs.cores);
  if (!Number.isInteger(count)) return true;
  return count >= cores.min && count <= cores.max;
}

/**
 * What is offered under a works line, in list order (the contract's list in, read ones only).
 * `cores` (`coreRangeOfLine`): a cable only inside the line's capacity (ADR-095).
 */
export function offeredForLine<T extends { state: MaterialState }>(
  list: readonly T[],
  main: string | null,
  featureType: string | null,
  cores: CoreRange | null = null,
): T[] {
  return list.filter(
    ({ state }) =>
      state.kind !== null &&
      main !== null &&
      state.main === main &&
      (state.place === null || state.place === featureType) &&
      fitsCapacity(state, cores),
  );
}

// ---------- the tube colour of a box (ADR-095, owner 2026-12-26) ----------

/**
 * The colours of the tubes of a bundle, in the owner's order; the supervisor picks one (owner: «هو
 * يختار علشان يبقي الموضوع مرن»: no colour is set by the tube's place). Stored as the code, which is
 * also what the cross-connection sheet writes (the client's sheets say «blue», «green»…). A colour
 * typed before ADR-095 stays as typed.
 */
export const TUBE_COLOURS = [
  'blue',
  'orange',
  'green',
  'brown',
  'slate',
  'white',
  'red',
  'black',
  'yellow',
  'violet',
  'rose',
  'aqua',
] as const;
export type TubeColour = (typeof TUBE_COLOURS)[number];
export const isTubeColour = (value: string | null | undefined): value is TubeColour =>
  (TUBE_COLOURS as readonly string[]).includes(value ?? '');

/** A material as recorded with its line (phone and web). */
export const RecordedMaterialSchema = z.strictObject({
  /** A name of the list offered under the line (compared by `materialNameKey`). */
  name: MaterialNameSchema,
  quantity: PositiveDecimal4,
  details: MaterialDetailsSchema.default({
    drumStart: null,
    drumEnd: null,
    bundleNo: null,
    tubeColour: null,
    address: null,
  }),
});
export type RecordedMaterial = z.infer<typeof RecordedMaterialSchema>;
export const RecordedMaterialsSchema = z.array(RecordedMaterialSchema).max(INSTALLED_MATERIALS_MAX);

/**
 * The materials of a returned line as they should be: `id: null` adds one, a recorded one left out
 * is removed; a recorded one keeps its name, unit and kind whatever `name` says.
 */
export const CorrectedMaterialsSchema = z
  .array(RecordedMaterialSchema.extend({ id: z.uuid().nullable() }))
  .max(INSTALLED_MATERIALS_MAX)
  .refine(
    (lines) => {
      const ids = lines.flatMap((line) => (line.id === null ? [] : [line.id.toLowerCase()]));
      return new Set(ids).size === ids.length;
    },
    { message: 'A material appears twice' },
  );
export type CorrectedMaterials = z.infer<typeof CorrectedMaterialsSchema>;

/**
 * Why the materials of a line are refused, on recording (`OP_REJECTION_CODES`), on a correction
 * and, for DRUM / CABLE, on approving the line (`LINE_REVIEW_CONFLICT_REASONS`). Details, as
 * strings: `index` (0-based among the line's materials), and
 * - MATERIAL_NOT_OFFERED: name.
 * - MATERIAL_DETAIL_INVALID: key, problem (`detailProblem`).
 * - DRUM_MISMATCH: drumLength, quantity.
 * - CABLE_MISMATCH: materials, works (no index).
 * - PATCH_CORDS_BELOW_MIN: minimum, recorded (no index): an update that records, or a correction
 *   that adds, changes or removes, a patch cord, and leaves the cabinet below its minimum with at
 *   least one patch cord recorded. Anything else is accepted and the cabinet shows the warning.
 * - BOX_MATERIAL_REQUIRED (ADR-084, no index): a line that installs a box has no material of kind
 *   `box` (`needsBoxMaterial`); on recording and on a correction, never on approval.
 */
export const LINE_MATERIAL_PROBLEMS = [
  'MATERIAL_NOT_OFFERED',
  'MATERIAL_DETAIL_INVALID',
  'DRUM_MISMATCH',
  'CABLE_MISMATCH',
  'PATCH_CORDS_BELOW_MIN',
  'BOX_MATERIAL_REQUIRED',
] as const;
export type LineMaterialProblem = (typeof LINE_MATERIAL_PROBLEMS)[number];
export interface LineMaterialRefusal {
  problem: LineMaterialProblem;
  details: Record<string, string>;
}

/**
 * The first problem of the materials of one works line, or null. `kindOf` gives the kind of a
 * material (its recorded kind, else of the offered list); null = not offered. The patch cord
 * minimum is the server's (it reads the whole cabinet). `needsBox` (ADR-084, `needsBoxMaterial`):
 * the line installs a box, so one of its materials must be of kind `box`.
 */
export function lineMaterialsProblem<T extends RecordedMaterial>(
  line: { main: string | null; quantity: string; hasCabinet: boolean; needsBox?: boolean },
  materials: readonly T[],
  kindOf: (material: T) => MaterialKind | null,
): LineMaterialRefusal | null {
  const checked: CheckedMaterial[] = [];
  for (const [i, material] of materials.entries()) {
    const index = String(i);
    const kind = kindOf(material);
    if (kind === null) {
      return { problem: 'MATERIAL_NOT_OFFERED', details: { index, name: material.name } };
    }
    const detail = detailProblem(materialDetailRule(kind, line.hasCabinet), material.details);
    if (detail !== null) {
      return { problem: 'MATERIAL_DETAIL_INVALID', details: { index, ...detail } };
    }
    const entry: CheckedMaterial = { kind, quantity: material.quantity, details: material.details };
    const drum = drumMismatch(entry);
    if (drum !== null) {
      return {
        problem: 'DRUM_MISMATCH',
        details: { index, drumLength: drum, quantity: material.quantity },
      };
    }
    checked.push(entry);
  }
  const cable = cableMismatch(line, checked);
  if (cable !== null) return { problem: 'CABLE_MISMATCH', details: { ...cable } };
  if (line.needsBox === true && !checked.some((material) => material.kind === 'box')) {
    return { problem: 'BOX_MATERIAL_REQUIRED', details: {} };
  }
  return null;
}

/** GET /projects/:projectId/cabinet-materials (`execution:read`, his sites): cabinets short of patch cords. */
export const CabinetMaterialWarningsResponseSchema = z.object({
  cabinets: z.array(
    z.object({
      siteId: z.uuid(),
      siteName: z.string(),
      cabinetName: z.string(),
      minimum: DecimalStringSchema,
      recorded: DecimalStringSchema,
      missing: DecimalStringSchema,
    }),
  ),
});
export type CabinetMaterialWarningsResponse = z.infer<typeof CabinetMaterialWarningsResponseSchema>;
