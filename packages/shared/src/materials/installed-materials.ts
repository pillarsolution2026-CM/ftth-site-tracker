import { z } from 'zod';
import { Decimal4StringSchema, DecimalStringSchema } from '../common/decimal.js';
import {
  LineReviewDecisionSchema,
  LineReviewStatusSchema,
  REVIEW_REASON_MAX_LENGTH,
} from '../execution/line-review.schemas.js';
import {
  MaterialKindSchema,
  MaterialSpecsSchema,
  MaterialStateSchema,
  type MaterialKind,
} from './material-rules.js';
import { MaterialNameSchema } from './materials.schemas.js';

/**
 * Installed materials (ADR-065, Phase 5 part 7-B). On the web, on an update already recorded:
 *
 * - The supervisor records materials on his own updates, his sites only. What he may pick: the
 *   contract's list (its own sheet, else the base list) limited to the works main groups of the
 *   update's lines that are not rejected; a splitter / patch cord also needs its place (cabinet or
 *   box element).
 * - QC / PM / admin decides per material line, like the work lines (`execution:review`).
 * - A recorded line keeps the name, unit, kind, specs and main group it was recorded with.
 * - Everything is append-only: a save is a new version, a decision is a new row.
 */

export const INSTALLED_MATERIALS_MAX = 200;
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
 * Blown cable (kind `abf`, all capacities together) against the blowing works lines of the SAME
 * update (quantity in force, rejected lines out). Lines must be the not-rejected ones. Null when
 * they match or no blown cable is recorded.
 */
export function cableMismatch(
  materials: readonly CheckedMaterial[],
  blowingQuantities: readonly string[],
): { materials: string; works: string } | null {
  const cables = materials.filter((line) => line.kind === 'abf');
  if (cables.length === 0) return null;
  const cable = sumQuantities(cables.map((line) => line.quantity));
  const works = sumQuantities(blowingQuantities);
  return scaled(cable) === scaled(works) ? null : { materials: cable, works };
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

export const InstalledMaterialDecisionSchema = z.object({
  decisionNo: z.number().int().min(1),
  decision: LineReviewDecisionSchema,
  reason: z.string().nullable(),
  decidedByName: z.string(),
  decidedAt: IsoSchema,
});

export const InstalledMaterialVersionSchema = z.object({
  versionNo: z.number().int().min(1),
  quantity: DecimalStringSchema,
  details: MaterialDetailsSchema,
  /** True = the supervisor took the line out (it no longer counts). */
  removed: z.boolean(),
  savedByName: z.string(),
  savedAt: IsoSchema,
});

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
  /** `returned` = the supervisor must save it again; saving it makes it pending. */
  status: LineReviewStatusSchema,
  reason: z.string().nullable(),
  /** In a client certificate in force (7-C): decisions and edits are locked. */
  inCertificate: z.boolean(),
  versions: z.array(InstalledMaterialVersionSchema),
  decisions: z.array(InstalledMaterialDecisionSchema),
});
export type InstalledMaterial = z.infer<typeof InstalledMaterialSchema>;

export const OfferedMaterialSchema = z.object({
  name: z.string(),
  unit: z.string(),
  state: MaterialStateSchema,
});
export type OfferedMaterial = z.infer<typeof OfferedMaterialSchema>;

export const PatchCordStateSchema = z.object({
  minimum: DecimalStringSchema,
  recorded: DecimalStringSchema,
  missing: DecimalStringSchema,
});

/** GET /projects/:projectId/execution-updates/:updateId/materials (`execution:read`, his sites). */
export const UpdateMaterialsResponseSchema = z.object({
  updateId: z.uuid(),
  /** Saves + decisions so far on this update: the optimistic lock of every write below. */
  version: z.number().int().min(0),
  canEdit: z.boolean(),
  canReview: z.boolean(),
  /** The update's element belongs to a cabinet (`materialDetailRule`). */
  hasCabinet: z.boolean(),
  /** What may be added, in list order. Empty when he cannot edit. */
  offered: z.array(OfferedMaterialSchema),
  /** Removed lines are left out. In recording order. */
  lines: z.array(InstalledMaterialSchema),
  /** Total of the update's blowing works lines (for the prefill and the check). */
  blowingQuantity: DecimalStringSchema,
  cableMismatch: z
    .object({ materials: DecimalStringSchema, works: DecimalStringSchema })
    .nullable(),
  /** Of the element's cabinet; null when it has none. */
  patchCords: PatchCordStateSchema.nullable(),
});
export type UpdateMaterialsResponse = z.infer<typeof UpdateMaterialsResponseSchema>;

/**
 * PUT …/execution-updates/:updateId/materials (`execution:write`, own update, his sites) →
 * UpdateMaterialsResponse. `lines` = every line he may edit (pending or returned) as it should
 * be: an editable line left out is removed; `id: null` adds a line. Approved and rejected lines
 * are not sent and stay. An unchanged pending line gets no new version; a returned line sent back
 * always gets one. All or nothing.
 */
export const SaveInstalledMaterialSchema = z.strictObject({
  id: z.uuid().nullable(),
  /** Of the list; ignored checks aside, an existing line keeps its recorded name. */
  name: MaterialNameSchema,
  quantity: PositiveDecimal4,
  details: MaterialDetailsSchema,
});
export const SaveUpdateMaterialsRequestSchema = z
  .strictObject({
    expectedVersion: z.number().int().min(0),
    lines: z.array(SaveInstalledMaterialSchema).max(INSTALLED_MATERIALS_MAX),
  })
  .superRefine((body, ctx) => {
    const ids = body.lines.flatMap((line) => (line.id === null ? [] : [line.id.toLowerCase()]));
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: 'custom', path: ['lines'], message: 'A line appears twice' });
    }
  });
export type SaveUpdateMaterialsRequest = z.infer<typeof SaveUpdateMaterialsRequestSchema>;

/**
 * POST /projects/:projectId/execution-review/updates/:updateId/materials (`execution:review`) →
 * UpdateMaterialsResponse. One or many lines of one update, all or nothing.
 */
export const ReviewUpdateMaterialsRequestSchema = z
  .strictObject({
    expectedVersion: z.number().int().min(0),
    decisions: z
      .array(
        z
          .strictObject({
            id: z.uuid(),
            decision: LineReviewDecisionSchema,
            reason: z.string().trim().min(1).max(REVIEW_REASON_MAX_LENGTH).nullable().default(null),
          })
          .refine((d) => d.decision === 'approve' || d.reason !== null, {
            message: 'A rejection or return needs a reason',
            path: ['reason'],
          }),
      )
      .min(1)
      .max(INSTALLED_MATERIALS_MAX),
  })
  .refine(
    (body) => new Set(body.decisions.map((d) => d.id.toLowerCase())).size === body.decisions.length,
    {
      message: 'A line appears twice',
      path: ['decisions'],
    },
  );
export type ReviewUpdateMaterialsRequest = z.infer<typeof ReviewUpdateMaterialsRequestSchema>;

/**
 * `details.reason` of 409 CONFLICT of both writes (404 for an update out of reach):
 * - MATERIALS_CHANGED: `expectedVersion` is old.
 * - NOT_OWN_UPDATE: only the supervisor who recorded the update saves its materials.
 * - LINE_LOCKED: the id is not an editable line of this update (save) / not a line (review).
 * - MATERIAL_NOT_OFFERED: a new line's name is not offered for this update. details.name.
 * - DETAIL_INVALID: details.index, key, problem (`detailProblem`).
 * - DRUM_MISMATCH: details.index, drumLength, quantity.
 * - CABLE_MISMATCH: details.materials, works. On a save that leaves blown cable not equal to the
 *   blowing works (unless it adds none and the recorded ones are no longer editable), and on approving a blown cable while it is so (a blowing line corrected later).
 * - PATCH_CORDS_BELOW_MIN: details.minimum, recorded. Only on a save that adds or changes a patch
 *   cord line; everything else is accepted and the cabinet shows the warning.
 * - LINE_IN_CERTIFICATE: the line is in an issued client certificate (review).
 * - REASON_REQUIRED / SAME_DECISION: as for work lines (changing an earlier decision).
 */
export const MATERIAL_CONFLICT_REASONS = [
  'MATERIALS_CHANGED',
  'NOT_OWN_UPDATE',
  'LINE_LOCKED',
  'MATERIAL_NOT_OFFERED',
  'DETAIL_INVALID',
  'DRUM_MISMATCH',
  'CABLE_MISMATCH',
  'PATCH_CORDS_BELOW_MIN',
  'REASON_REQUIRED',
  'SAME_DECISION',
  'LINE_IN_CERTIFICATE',
] as const;
export type MaterialConflictReason = (typeof MATERIAL_CONFLICT_REASONS)[number];

/** Part of every row of the updates list: material lines of the update (removed ones out). */
export const UpdateMaterialCountsSchema = z.object({
  total: z.number().int().min(0),
  pending: z.number().int().min(0),
  returned: z.number().int().min(0),
});
export type UpdateMaterialCounts = z.infer<typeof UpdateMaterialCountsSchema>;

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
