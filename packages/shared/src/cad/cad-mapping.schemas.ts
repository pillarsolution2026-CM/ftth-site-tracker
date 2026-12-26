import { z } from 'zod';
import {
  CabinetRoleSchema,
  FEATURE_TYPES,
  FeatureKindSchema,
  ItemStatusSchema,
  POINT_FEATURE_TYPES,
  PointFeatureTypeSchema,
  type FeatureType,
  isPointFeatureType,
} from '../design/feature-types.js';
import { CadFileStatusSchema } from './cad-file.schemas.js';
import { CrsDetectionSchema, ProjectEpsgSchema } from './crs-detection.schemas.js';
import { DrawingUnitSchema } from './drawing-units.js';
import { PlacementSchema } from './placement.schemas.js';
import type { DrawingKind } from './drawing-kind.schemas.js';
import {
  HandholeTypeSchema,
  MAX_BUNDLE_WAYS,
  TEXT_ROLES,
  TEXT_ROLES_BY_KIND,
  TextRoleSchema,
  textRoleFitsTarget,
  type TextRole,
} from './text-roles.js';

/**
 * Mapping = how a processed drawing becomes design features (ADR-017). One mapping per CAD file,
 * edited by the PM; a design revision stores a frozen copy of it.
 *
 * Targets:
 * - a feature type (`route` | `box` | `hhi` | `joint` | `mh` | `cabinet` | `ring`);
 * - `label`: texts on the layer are candidates for text-to-feature linking;
 * - `zone` (ADR-041, Secondary only): lines around a cabinet and its boxes; open lines allowed;
 *   display only, never a feature; used by the «cabinet without a zone» check;
 * - `connector_mark` (ADR-097, Secondary only): what is drawn on this layer or block marks a duct
 *   connector or a bundle's end. Never a feature: it says where a single starts;
 * - `background`: drawn in the background tiles only (buildings, roads, street names);
 * - `ignore`: not used at all. Layers without a rule are ignored.
 */
export const MAPPING_TARGETS = [
  ...FEATURE_TYPES,
  'label',
  'zone',
  'connector_mark',
  'background',
  'ignore',
] as const;
export const MappingTargetSchema = z.enum(MAPPING_TARGETS);
export type MappingTarget = z.infer<typeof MappingTargetSchema>;

const Name = z.string().min(1).max(255);

/**
 * Rule semantics (applied by the worker when a revision is built):
 * - `layer` → `route`: every curve on the layer is one route feature.
 * - `layer` → point type: every INSERT on the layer is one feature (unless a `block` rule matches),
 *   and so is every group of closed shapes (circle, hatch, closed polyline) touching each other on
 *   the layer (ADR-033). A point's position is the centre of what is drawn (ADR-032).
 * - `layer` → feature type, `label`: its texts are link candidates.
 * - `block` (by block name, any layer) → point type | `connector_mark` | `background` | `ignore`; wins
 *   over the layer rule.
 * - `text` (exact text, trimmed and case-insensitive, on one layer) → point type: one feature at the
 *   text's insertion point (e.g. "NEW-HHI" on layer RRR = handhole). Such texts are not linked.
 *
 * A rule to a feature type may also carry (ADR-033/034): `kind` (free, e.g. `1x12w`, `144`),
 * `status` (`new` | `existing`, default `new`) and, for `cabinet` only and required, `role`
 * (`main` | `sub`). Features keep them in `attrs`; revision totals are given per combination.
 */
const FeatureAttrs = {
  kind: FeatureKindSchema.optional(),
  role: CabinetRoleSchema.optional(),
  status: ItemStatusSchema.optional(),
};

/**
 * ADR-041 (reading by meaning), `layer` rules only:
 * - `textRoles`: what the layer's texts mean (see `text-roles.ts`); allowed when the target is
 *   `label` or the roles' feature type; unique; order is irrelevant (TEXT_ROLES order decides).
 *   A layer may carry several roles (Al-Fath EXCH = bundle_label + cable_label + cable_spare).
 * - `ways`: the bundle type of a `route` layer (1 = 1way … 24 = 24way); labels are compared with
 *   it (LABEL_TYPE_MISMATCH) and 1way routes give connectors. Suggested by `suggestBundleWays`.
 * - `handholeTypeAliases`: on a layer that reads `handhole_type`, the PM's confirmation of a type
 *   written another way in THIS drawing (owner 2026-11-11: «HH2» → HH-II); until confirmed such a
 *   text is HANDHOLE_TYPE_UNKNOWN. Keys are compared trimmed, case-insensitively.
 * Rules without them read exactly as before (Phase 1, see `readingModeOf`).
 */
export const MAX_HANDHOLE_TYPE_ALIASES = 50;
const LayerMeaning = {
  textRoles: z
    .array(TextRoleSchema)
    .min(1)
    .max(TEXT_ROLES.length)
    .refine((roles) => new Set(roles).size === roles.length, 'Duplicate text role')
    .optional(),
  ways: z.number().int().min(1).max(MAX_BUNDLE_WAYS).optional(),
  handholeTypeAliases: z
    .record(z.string().trim().min(1).max(16), HandholeTypeSchema)
    .refine((m) => Object.keys(m).length <= MAX_HANDHOLE_TYPE_ALIASES, 'Too many type aliases')
    .optional(),
};

export const MappingRuleSchema = z
  .discriminatedUnion('source', [
    z.object({
      source: z.literal('layer'),
      layer: Name,
      target: MappingTargetSchema,
      ...FeatureAttrs,
      ...LayerMeaning,
    }),
    z.object({
      source: z.literal('block'),
      block: Name,
      target: z.enum([...POINT_FEATURE_TYPES, 'connector_mark', 'background', 'ignore']),
      ...FeatureAttrs,
    }),
    z.object({
      source: z.literal('text'),
      layer: Name,
      text: z.string().trim().min(1).max(255),
      target: PointFeatureTypeSchema,
      ...FeatureAttrs,
    }),
  ])
  .superRefine((rule, ctx) => {
    const isFeature = (FEATURE_TYPES as readonly string[]).includes(rule.target);
    if (rule.target === 'cabinet' && rule.role === undefined) {
      ctx.addIssue({ code: 'custom', path: ['role'], message: 'A cabinet rule needs a role' });
    }
    if (rule.target !== 'cabinet' && rule.role !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['role'], message: 'Only cabinet rules have a role' });
    }
    for (const key of ['kind', 'status'] as const) {
      if (!isFeature && rule[key] !== undefined) {
        ctx.addIssue({ code: 'custom', path: [key], message: `Only feature rules have a ${key}` });
      }
    }
    if (rule.source !== 'layer') return;
    rule.textRoles?.forEach((role, index) => {
      if (!textRoleFitsTarget(role, rule.target)) {
        ctx.addIssue({
          code: 'custom',
          path: ['textRoles', index],
          message: `Text role ${role} does not fit target ${rule.target}`,
        });
      }
    });
    if (rule.ways !== undefined && rule.target !== 'route') {
      ctx.addIssue({ code: 'custom', path: ['ways'], message: 'Only route rules have ways' });
    }
    if (rule.handholeTypeAliases !== undefined && !rule.textRoles?.includes('handhole_type')) {
      ctx.addIssue({
        code: 'custom',
        path: ['handholeTypeAliases'],
        message: 'Type aliases need the handhole_type text role',
      });
    }
  });
export type MappingRule = z.infer<typeof MappingRuleSchema>;

/**
 * `legacy`: no rule carries text roles or targets `zone` — the drawing is read exactly as in
 * Phase 1 (box code = nearest N-N text, ADR-019 checks only). `roles`: the drawing kind's reading
 * and checks of ADR-041 run. Mirrored by the worker.
 */
export const READING_MODES = ['legacy', 'roles'] as const;
export type ReadingMode = (typeof READING_MODES)[number];

const readsByMeaning = (rule: MappingRule): boolean =>
  rule.source === 'layer' && (rule.textRoles !== undefined || rule.target === 'zone');

export function readingModeOf(rules: readonly MappingRule[]): ReadingMode {
  return rules.some(readsByMeaning) ? 'roles' : 'legacy';
}

/** Why the API refuses a saved mapping for the file's drawing kind (422, `details.reason`). */
export const MAPPING_KIND_ISSUES = [
  'ROLE_NOT_FOR_KIND',
  'ZONE_NOT_FOR_KIND',
  'CONNECTOR_MARK_NOT_FOR_KIND',
] as const;
export type MappingKindIssue = (typeof MAPPING_KIND_ISSUES)[number];

export interface MappingKindProblem {
  index: number;
  reason: MappingKindIssue;
  role: TextRole | null;
}

/**
 * Rules that do not belong to the file's drawing kind: a text role outside TEXT_ROLES_BY_KIND, or
 * a `zone` or `connector_mark` rule in a General. Checked by the API on PUT …/mapping (the schema has no kind).
 */
export function mappingKindProblems(
  rules: readonly MappingRule[],
  kind: DrawingKind,
): MappingKindProblem[] {
  const allowed = TEXT_ROLES_BY_KIND[kind];
  const out: MappingKindProblem[] = [];
  rules.forEach((rule, index) => {
    if (rule.target === 'connector_mark' && kind !== 'secondary') {
      out.push({ index, reason: 'CONNECTOR_MARK_NOT_FOR_KIND', role: null });
    }
    if (rule.source !== 'layer') return;
    if (rule.target === 'zone' && kind !== 'secondary') {
      out.push({ index, reason: 'ZONE_NOT_FOR_KIND', role: null });
    }
    for (const role of rule.textRoles ?? []) {
      if (!allowed.includes(role)) out.push({ index, reason: 'ROLE_NOT_FOR_KIND', role });
    }
  });
  return out;
}

export const MAX_MAPPING_RULES = 2000;

export function mappingRuleKey(rule: MappingRule): string {
  switch (rule.source) {
    case 'layer':
      return `layer:${rule.layer}`;
    case 'block':
      return `block:${rule.block}`;
    case 'text':
      return `text:${rule.layer}:${rule.text.trim().toLowerCase()}`;
  }
}

/** PUT …/cad-files/:cadFileId/mapping */
export const CadMappingInputSchema = z
  .object({
    rules: z.array(MappingRuleSchema).max(MAX_MAPPING_RULES),
    /** Confirmed by the PM (suggested by CRS detection). */
    crsEpsg: ProjectEpsgSchema,
    /** Chosen by the PM; no default (ADR-018). */
    drawingUnit: DrawingUnitSchema,
    /** null on the first save, then the version read (optimistic concurrency). */
    version: z.number().int().min(1).nullable(),
    /** Where the drawing sits (ADR-035); null = as drawn, already in the project CRS. */
    placement: PlacementSchema.nullable().default(null),
  })
  .superRefine((input, ctx) => {
    const seen = new Set<string>();
    input.rules.forEach((rule, index) => {
      const key = mappingRuleKey(rule);
      if (seen.has(key)) {
        ctx.addIssue({ code: 'custom', path: ['rules', index], message: `Duplicate rule ${key}` });
      }
      seen.add(key);
    });
  });
export type CadMappingInput = z.infer<typeof CadMappingInputSchema>;

export const CadMappingSchema = z.object({
  cadFileId: z.uuid(),
  rules: z.array(MappingRuleSchema),
  crsEpsg: z.number().int(),
  drawingUnit: DrawingUnitSchema,
  /** Decimal string from METRES_PER_UNIT, e.g. "0.0254". */
  metresPerUnit: z.string(),
  placement: PlacementSchema.nullable().default(null),
  version: z.number().int().min(1),
  updatedById: z.uuid().nullable(),
  updatedAt: z.iso.datetime(),
});
export type CadMapping = z.infer<typeof CadMappingSchema>;

export const SUGGESTION_SOURCES = ['name_pattern', 'default'] as const;

export const MappingLayerRowSchema = z.object({
  name: z.string(),
  aciColor: z.number().int().min(1).max(255),
  trueColor: z.number().int().nullable(),
  isOn: z.boolean(),
  entityCounts: z.record(z.string(), z.number().int().min(0)),
  entityTotal: z.number().int().min(0),
  suggestedTarget: MappingTargetSchema,
  suggestionSource: z.enum(SUGGESTION_SOURCES),
});
export type MappingLayerRow = z.infer<typeof MappingLayerRowSchema>;

export const MappingBlockRowSchema = z.object({
  name: z.string(),
  count: z.number().int().min(1),
  layers: z.array(z.string()),
  /** null = no suggestion (the layer rule applies). */
  suggestedTarget: MappingTargetSchema.nullable(),
});
export type MappingBlockRow = z.infer<typeof MappingBlockRowSchema>;

/** Distinct readable texts per layer (most frequent first), to pick `text` rules from. */
export const MappingTextRowSchema = z.object({
  layer: z.string(),
  text: z.string(),
  count: z.number().int().min(1),
  suggestedTarget: MappingTargetSchema.nullable(),
});
export type MappingTextRow = z.infer<typeof MappingTextRowSchema>;

export const MAPPING_TEXT_ROWS_LIMIT = 300;

/** GET …/cad-files/:cadFileId/mapping */
export const CadMappingViewSchema = z.object({
  cadFileId: z.uuid(),
  fileStatus: CadFileStatusSchema,
  projectEpsg: z.number().int(),
  insUnits: z.number().int().nullable(),
  crsDetection: CrsDetectionSchema.nullable(),
  layers: z.array(MappingLayerRowSchema),
  blocks: z.array(MappingBlockRowSchema),
  texts: z.array(MappingTextRowSchema),
  /** null until the PM saves a mapping. */
  mapping: CadMappingSchema.nullable(),
});
export type CadMappingView = z.infer<typeof CadMappingViewSchema>;

// ---------- name-based suggestions (only suggestions: the PM confirms every rule) ----------

/**
 * Patterns from the build plan's examples: `N_DUC_CBL` → route, `sub` → box, `NEW-HHI` → hhi,
 * `JONT 144` → joint. Label layers are recognised by TXT/TEXT/CAP in the name. Anything else is
 * suggested as background. These are hints, never business rules.
 */
const LAYER_PATTERNS: readonly (readonly [RegExp, MappingTarget])[] = [
  [/N[_-]?DUC[_-]?CBL/i, 'route'],
  [/^sub$/i, 'box'],
  [/HHI/i, 'hhi'],
  [/^jo?i?nt\b/i, 'joint'],
  [/(^|[_\s-])(TXT|TEXT)([_\s-]|$)|^CAP\b/i, 'label'],
];
/** ADR-097, a Secondary only: what the marks of the duct connectors and bundle ends are named. */
const CONNECTOR_MARK_PATTERN = /connector|bundle[\s_-]*end/i;
const BLOCK_PATTERNS: readonly (readonly [RegExp, FeatureType])[] = [
  [/^sub$/i, 'box'],
  [/HHI/i, 'hhi'],
  [/^jo?i?nt\b/i, 'joint'],
];
const TEXT_PATTERNS: readonly (readonly [RegExp, FeatureType])[] = [[/^NEW[-_ ]?HHI$/i, 'hhi']];

export function suggestLayerTarget(
  name: string,
  kind: DrawingKind | null = null,
): {
  target: MappingTarget;
  source: (typeof SUGGESTION_SOURCES)[number];
} {
  if (kind === 'secondary' && CONNECTOR_MARK_PATTERN.test(name)) {
    return { target: 'connector_mark', source: 'name_pattern' };
  }
  const hit = LAYER_PATTERNS.find(([re]) => re.test(name.trim()));
  return hit
    ? { target: hit[1], source: 'name_pattern' }
    : { target: 'background', source: 'default' };
}

export function suggestBlockTarget(name: string): FeatureType | null {
  return BLOCK_PATTERNS.find(([re]) => re.test(name.trim()))?.[1] ?? null;
}

export function suggestTextTarget(text: string): FeatureType | null {
  return TEXT_PATTERNS.find(([re]) => re.test(text.trim()))?.[1] ?? null;
}

/** True when a rule target creates point features (used by the UI to validate block/text rules). */
export function isPointTarget(target: string): boolean {
  return isPointFeatureType(target);
}
