import { z } from 'zod';
import { MaterialChoiceSchema, MaterialStateSchema } from './material-rules.js';

/**
 * Materials lists (ADR-065, Phase 5 part 7-A). Platform admin only.
 *
 * - Base list: `BASE_MATERIALS` plus the admin's append-only changes (added or taken out).
 * - A contract may have its own sheet (الصنف / الوحدة, .xlsx), uploaded at any time, also after
 *   approval; it REPLACES the base list for that contract. The latest upload is in force.
 * - A choice for a name (kind, specs, works main group) holds for every list and every contract.
 * - Warnings never block anything (owner 2026-11-28: «لا يطلع تحذير و العقد يعتمد عادي»).
 */

export const MATERIAL_NAME_MAX = 300;
export const MATERIAL_UNIT_MAX = 40;
/** technical: the sheet's limits. */
export const MATERIALS_SHEET_MAX_BYTES = 5 * 1024 * 1024;
export const MAX_CONTRACT_MATERIALS = 2000;

/** Header texts of the sheet (compared by `groupTextKey`; other columns are ignored). */
export const MATERIALS_SHEET_HEADERS = { name: 'الصنف', unit: 'الوحدة' } as const;

const safeText = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((text) => !/[\p{Cc}‪-‮⁦-⁩]/u.test(text), 'Invalid character');
export const MaterialNameSchema = safeText(MATERIAL_NAME_MAX);
export const MaterialUnitSchema = safeText(MATERIAL_UNIT_MAX);

/**
 * `unread`: the name gives no kind and nobody set it. `no_works_group`: its works main group has
 * no line in this contract's BOQ (contract lists only).
 */
export const MATERIAL_WARNINGS = ['unread', 'no_works_group'] as const;
export const MaterialWarningSchema = z.enum(MATERIAL_WARNINGS);
export type MaterialWarning = z.infer<typeof MaterialWarningSchema>;

export const MaterialRowSchema = z.object({
  /** `materialNameKey` of the name. */
  key: z.string(),
  name: z.string(),
  unit: z.string(),
  state: MaterialStateSchema,
  warning: MaterialWarningSchema.nullable(),
  /** Version of the name's choice (0 = never set), for `SetMaterialChoiceRequest`. */
  choiceVersion: z.number().int().min(0),
});
export type MaterialRow = z.infer<typeof MaterialRowSchema>;

/** GET /admin/materials */
export const MaterialsAdminResponseSchema = z.object({
  /** The base list in force, in list order, additions last. */
  base: z.array(MaterialRowSchema),
  /**
   * Names not read yet, in the base list and in the sheet in force of every contract: one row per
   * key, with how many contract sheets hold it (0 = only the base list).
   */
  unread: z.array(
    z.object({
      key: z.string(),
      name: z.string(),
      unit: z.string(),
      contractCount: z.number().int().min(0),
      choiceVersion: z.number().int().min(0),
    }),
  ),
  /** Works main groups of every contract BOQ and of the known kinds, for the picker. Sorted. */
  knownMains: z.array(z.string()),
});
export type MaterialsAdminResponse = z.infer<typeof MaterialsAdminResponseSchema>;

/**
 * PUT /admin/materials/choice → MaterialsAdminResponse. `choice: null` = back to the rule.
 * 409 CONFLICT when `expectedVersion` is not the name's current choice version. The name need not
 * be in a list (the choice is kept for later sheets).
 */
export const SetMaterialChoiceRequestSchema = z.strictObject({
  name: MaterialNameSchema,
  choice: MaterialChoiceSchema.nullable(),
  expectedVersion: z.number().int().min(0),
});
export type SetMaterialChoiceRequest = z.infer<typeof SetMaterialChoiceRequestSchema>;

/**
 * PUT /admin/materials/base → MaterialsAdminResponse. Adds a material to the base list (409 when
 * its key is already in it); `active: false` takes it out (404 when not in it). Append-only; never
 * changes a contract's own sheet or a recorded material.
 */
export const SetBaseMaterialRequestSchema = z.strictObject({
  name: MaterialNameSchema,
  unit: MaterialUnitSchema,
  active: z.boolean(),
});
export type SetBaseMaterialRequest = z.infer<typeof SetBaseMaterialRequestSchema>;

/**
 * GET /admin/contracts/:contractId/materials,
 * PUT /admin/contracts/:contractId/materials/sheet (multipart `file`, .xlsx) and
 * DELETE /admin/contracts/:contractId/materials/sheet (back to the base list, as an append-only
 * row; 404 when the contract has no sheet) → ContractMaterialsResponse.
 */
export const ContractMaterialsResponseSchema = z.object({
  contractId: z.uuid(),
  /** Null = the contract uses the base list. */
  sheet: z
    .object({
      fileName: z.string(),
      uploadedAt: z.iso.datetime({ offset: true }),
      uploadedByName: z.string(),
    })
    .nullable(),
  /** In list order. */
  rows: z.array(MaterialRowSchema),
  knownMains: z.array(z.string()),
});
export type ContractMaterialsResponse = z.infer<typeof ContractMaterialsResponseSchema>;

/**
 * 422 IMPORT_INVALID of the upload: nothing is stored.
 * - `header_missing`: no row with both headers on any sheet (row 0).
 * - `empty`: no material under the headers (row 0).
 * - `too_many`: more than MAX_CONTRACT_MATERIALS (row 0).
 * - `name_missing` / `unit_missing` / `invalid_text`: that row.
 * - `duplicate`: the name (by key) is in an earlier row with another unit. The same name with the
 *   same unit is taken once.
 */
export const MATERIALS_SHEET_PROBLEMS = [
  'header_missing',
  'empty',
  'too_many',
  'name_missing',
  'unit_missing',
  'invalid_text',
  'duplicate',
] as const;
export const MaterialsSheetProblemSchema = z.object({
  problem: z.enum(MATERIALS_SHEET_PROBLEMS),
  /** Excel row number. */
  row: z.number().int().min(0),
  name: z.string().nullable(),
});
export type MaterialsSheetProblem = z.infer<typeof MaterialsSheetProblemSchema>;
export const MaterialsSheetInvalidDetailsSchema = z.object({
  reason: z.literal('MATERIALS_SHEET'),
  problems: z.array(MaterialsSheetProblemSchema),
});
export type MaterialsSheetInvalidDetails = z.infer<typeof MaterialsSheetInvalidDetailsSchema>;
