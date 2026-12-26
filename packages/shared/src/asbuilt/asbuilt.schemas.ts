import { z } from 'zod';
import { DrawingKindSchema } from '../cad/drawing-kind.schemas.js';
import { DecimalStringSchema } from '../common/decimal.js';
import { MAX_ABS_COORDINATE_M, ProjectXYSchema, type ProjectXY } from '../common/project-xy.js';
import {
  FeatureKindSchema,
  FeatureTypeSchema,
  ItemStatusSchema,
  PointFeatureTypeSchema,
} from '../design/feature-types.js';
import { GpsFixSchema } from '../execution/execution.schemas.js';

/**
 * As-Built editing (Phase 4, ADR-030). Contract details: `docs/phase-4-contracts.md`.
 *
 * - The design revision is never changed. As-Built is separate state keyed by the same feature
 *   ids, plus features the supervisor added (`added = true`).
 * - Every edit is one immutable record sent through the Phase 3 sync path as the operation
 *   `asbuilt_edit.record` with its `clientOpId`; resends are idempotent.
 * - An edit changes nothing until it is approved on the web. Only approved edits make the
 *   As-Built state; the approved route length is what quantities read (Phase 5).
 * - Coordinates are metres in the project CRS (as in the offline bundle); never WGS 84.
 */

/** technical limits; the owner may tune them. */
export const ASBUILT_LIMITS = {
  /** Vertices of one route (same cap as arc flattening: 2048 segments). */
  maxRouteVertices: 2049,
  labelMaxLength: 200,
  noteMaxLength: 2000,
  reviewReasonMaxLength: 2000,
  /** |x| and |y| in project-CRS metres (UTM eastings/northings are well below). */
  maxAbsCoordinate: MAX_ABS_COORDINATE_M,
  /** Edits returned by one page of the review list. */
  maxListPage: 200,
} as const;

/** Layer names of the As-Built DXF export (build plan, Phase 4). */
export const ASBUILT_DXF_LAYERS = {
  edits: 'ASBUILT_EDITS',
  added: 'ASBUILT_ADDED',
} as const;

export const AsBuiltPointSchema = z.object({
  type: z.literal('Point'),
  coordinates: ProjectXYSchema,
});
export type AsBuiltPoint = z.infer<typeof AsBuiltPointSchema>;

export const AsBuiltLineStringSchema = z
  .object({
    type: z.literal('LineString'),
    coordinates: z.array(ProjectXYSchema).min(2).max(ASBUILT_LIMITS.maxRouteVertices),
  })
  .superRefine((line, ctx) => {
    // Two equal consecutive vertices make a zero-length segment: a route with no direction there.
    for (let i = 1; i < line.coordinates.length; i += 1) {
      const [ax, ay] = line.coordinates[i - 1] as ProjectXY;
      const [bx, by] = line.coordinates[i] as ProjectXY;
      if (ax === bx && ay === by) {
        ctx.addIssue({
          code: 'custom',
          path: ['coordinates', i],
          message: 'Repeated consecutive vertex',
        });
      }
    }
  });
export type AsBuiltLineString = z.infer<typeof AsBuiltLineStringSchema>;

export const AsBuiltGeometrySchema = z.union([AsBuiltPointSchema, AsBuiltLineStringSchema]);
export type AsBuiltGeometry = z.infer<typeof AsBuiltGeometrySchema>;

/**
 * A geometry the server answers with (ADR-097). The rules above are for what a supervisor draws; a
 * route of the design is as it was drawn: a flattened curve kept in millimetres repeats points and
 * may have any number of them. It must never make a whole drawing unreadable.
 */
export const DrawnGeometrySchema = z.union([
  AsBuiltPointSchema,
  z.object({ type: z.literal('LineString'), coordinates: z.array(ProjectXYSchema).min(2) }),
]);

/**
 * Label text: trimmed, 1..200 characters, no control characters (they would break a DXF text
 * entity or a log line; they never come from a keyboard) and no bidi embedding, override or isolate
 * characters (security review L4: they can show a code reversed). LRM/RLM marks stay allowed.
 */
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/u;
/** Free text (notes, reasons): line breaks and tabs allowed, other control characters not. */
// eslint-disable-next-line no-control-regex
const TEXT_CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u;

export const AsBuiltLabelSchema = z
  .string()
  .trim()
  .min(1)
  .max(ASBUILT_LIMITS.labelMaxLength)
  .refine((value) => !CONTROL_CHARS.test(value), 'Label must not contain control characters');

const NoteSchema = z
  .string()
  .trim()
  .min(1)
  .max(ASBUILT_LIMITS.noteMaxLength)
  .refine((value) => !TEXT_CONTROL_CHARS.test(value), 'Control characters');

/**
 * The mobile tools. Phase 4 (roadmap):
 * - `move`: drag a point feature (box, hhi, joint, mh) to a new position.
 * - `reshape`: edit a route's vertices (grips: move, insert, remove).
 * - `add_route`: draw a new route (PLINE).
 * - `add_symbol`: insert a new point feature (INSERT) of an allowed point type.
 * - `label`: change the label text (DDEDIT).
 *
 * ADR-097 (phone and web), the element's DATA; nothing is ever deleted:
 * - `cancel` / `restore`: the element will not be built («ملغي»), and back.
 * - `convert`: a box becomes a رينج (a single laid and ready, no box will be installed), and back.
 * - `change`: number / name, type, new or existing. «As Built» shows the new value over the old.
 */
export const ASBUILT_SHAPE_KINDS = ['move', 'reshape', 'add_route', 'add_symbol', 'label'] as const;
export const ASBUILT_DATA_KINDS = ['cancel', 'restore', 'convert', 'change'] as const;
export const ASBUILT_EDIT_KINDS = [...ASBUILT_SHAPE_KINDS, ...ASBUILT_DATA_KINDS] as const;
export const AsBuiltEditKindSchema = z.enum(ASBUILT_EDIT_KINDS);
export type AsBuiltEditKind = z.infer<typeof AsBuiltEditKindSchema>;
export type AsBuiltDataKind = (typeof ASBUILT_DATA_KINDS)[number];
export const ASBUILT_ADD_KINDS = ['add_route', 'add_symbol'] as const;

export function isAddKind(kind: AsBuiltEditKind): kind is 'add_route' | 'add_symbol' {
  return kind === 'add_route' || kind === 'add_symbol';
}
export function isDataKind(kind: AsBuiltEditKind): kind is AsBuiltDataKind {
  return (ASBUILT_DATA_KINDS as readonly string[]).includes(kind);
}

/** What a box may become and back (ADR-033 `ring` = the owner's «رينج»). */
export const ASBUILT_CONVERT_TYPES = ['box', 'ring'] as const;
export const AsBuiltConvertTypeSchema = z.enum(ASBUILT_CONVERT_TYPES);
export type AsBuiltConvertType = z.infer<typeof AsBuiltConvertTypeSchema>;

const ElementCode = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine((value) => !CONTROL_CHARS.test(value), 'Control characters');
const ElementKind = FeatureKindSchema.refine(
  (value) => !CONTROL_CHARS.test(value),
  'Control characters',
);
/** The data an element was really built with; only the fields that changed. */
export const ElementChangesSchema = z
  .strictObject({
    /** Its number or name («1-4/14», «CH05»). */
    code: ElementCode.optional(),
    /** Its type as the drawing writes it (a room «HH-II», a joint «144»). */
    kind: ElementKind.optional(),
    status: ItemStatusSchema.optional(),
  })
  .refine((changes) => Object.values(changes).some((value) => value !== undefined), {
    message: 'Nothing changed',
  });
export type ElementChanges = z.infer<typeof ElementChangesSchema>;

/**
 * The approved version the device drew on. Geometry, label and data (ADR-097) have separate
 * versions so one never makes a pending edit of another stale. 0 = the design as published (nothing
 * approved yet).
 */
const BaseVersionSchema = z.number().int().min(0).max(1_000_000);

/** ADR-097: the drawing layer the new element is on: it gives its type, ways and colour. */
const LayerSchema = z.string().trim().min(1).max(255).nullable().default(null);

const Common = {
  /** Existing feature id, or a new client-generated UUID for `add_*`. */
  featureId: z.uuid(),
  /** The published revision the supervisor was looking at. */
  designRevisionId: z.uuid(),
  note: NoteSchema.nullable(),
  /** Evidence only; never used to place geometry. */
  gps: GpsFixSchema.nullable(),
};

export const AsBuiltEditPayloadSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('move'),
    ...Common,
    baseVersion: BaseVersionSchema,
    geometry: AsBuiltPointSchema,
  }),
  z.object({
    kind: z.literal('reshape'),
    ...Common,
    baseVersion: BaseVersionSchema,
    geometry: AsBuiltLineStringSchema,
  }),
  z.object({
    kind: z.literal('add_route'),
    ...Common,
    geometry: AsBuiltLineStringSchema,
    label: AsBuiltLabelSchema.nullable(),
    layer: LayerSchema,
  }),
  z.object({
    kind: z.literal('add_symbol'),
    ...Common,
    featureType: PointFeatureTypeSchema,
    geometry: AsBuiltPointSchema,
    label: AsBuiltLabelSchema.nullable(),
    layer: LayerSchema,
  }),
  z.object({
    kind: z.literal('label'),
    ...Common,
    baseVersion: BaseVersionSchema,
    label: AsBuiltLabelSchema,
  }),
  z.object({ kind: z.literal('cancel'), ...Common, baseVersion: BaseVersionSchema }),
  z.object({ kind: z.literal('restore'), ...Common, baseVersion: BaseVersionSchema }),
  z.object({
    kind: z.literal('convert'),
    ...Common,
    baseVersion: BaseVersionSchema,
    to: AsBuiltConvertTypeSchema,
  }),
  z.object({
    kind: z.literal('change'),
    ...Common,
    baseVersion: BaseVersionSchema,
    changes: ElementChangesSchema,
  }),
]);
export type AsBuiltEditPayload = z.infer<typeof AsBuiltEditPayloadSchema>;

export const RecordAsBuiltEditOpSchema = z.object({
  kind: z.literal('asbuilt_edit.record'),
  clientOpId: z.uuid(),
  /** Device clock when saved; evidence only. */
  capturedAt: z.iso.datetime({ offset: true }),
  payload: AsBuiltEditPayloadSchema,
});
export type RecordAsBuiltEditOp = z.infer<typeof RecordAsBuiltEditOpSchema>;

// ---------------------------------------------------------------------------------------------
// Server records

export const ASBUILT_EDIT_STATUSES = ['pending', 'approved', 'rejected'] as const;
export const AsBuiltEditStatusSchema = z.enum(ASBUILT_EDIT_STATUSES);
export type AsBuiltEditStatus = z.infer<typeof AsBuiltEditStatusSchema>;

/**
 * Server flags for the reviewer (never a rejection, ADR-024/030):
 * - BASE_OUTDATED: another edit of the same feature (geometry or label) was approved after the
 *   version this edit was drawn on. Approval is then refused (409 STALE_BASE): reject it, the
 *   supervisor redraws on the current state.
 * - REVISION_OUTDATED / FEATURE_REMOVED / CLOCK_AHEAD: as for execution updates.
 */
export const ASBUILT_EDIT_FLAGS = [
  'BASE_OUTDATED',
  'REVISION_OUTDATED',
  'FEATURE_REMOVED',
  'CLOCK_AHEAD',
  /**
   * ADR-054 (security review M2): sites have no boundary, so a supervisor's edit is kept to the
   * drawing it is recorded on only by review: the edited geometry reaches outside the extent of
   * that drawing's design features (plus a tolerance). Never a rejection.
   */
  'OUTSIDE_DRAWING',
] as const;
export const AsBuiltEditFlagSchema = z.enum(ASBUILT_EDIT_FLAGS);
export type AsBuiltEditFlag = z.infer<typeof AsBuiltEditFlagSchema>;

export const AsBuiltEditSchema = z.object({
  id: z.uuid(),
  clientOpId: z.uuid(),
  featureId: z.uuid(),
  kind: AsBuiltEditKindSchema,
  featureType: FeatureTypeSchema,
  designRevisionId: z.uuid(),
  /** null for `add_*` (nothing existed before). */
  baseVersion: z.number().int().min(0).nullable(),
  /** Proposed geometry (project CRS); null for `label`. */
  geometry: DrawnGeometrySchema.nullable(),
  /** Proposed label (`label`, `add_*`). */
  label: z.string().nullable(),
  /** ST_Length of the proposed route in metres (3 dp), computed by the server; null otherwise. */
  lengthM: DecimalStringSchema.nullable(),
  note: z.string().nullable(),
  userId: z.uuid(),
  userName: z.string(),
  deviceId: z.uuid(),
  capturedAt: z.iso.datetime({ offset: true }),
  receivedAt: z.iso.datetime({ offset: true }),
  flags: z.array(AsBuiltEditFlagSchema),
  status: AsBuiltEditStatusSchema,
  reviewReason: z.string().nullable(),
  reviewedBy: z.uuid().nullable(),
  reviewedAt: z.iso.datetime({ offset: true }).nullable(),
  /** Version this edit created when approved (of its own axis); null otherwise. */
  approvedVersion: z.number().int().min(1).nullable(),
  /** ADR-097: `convert`. The rest of the new fields: null on every other kind. */
  convertTo: AsBuiltConvertTypeSchema.nullable().default(null),
  /** `change`. */
  changes: ElementChangesSchema.nullable().default(null),
  /** `add_*`: its drawing layer. */
  layer: z.string().nullable().default(null),
  /**
   * `add_*` on a Secondary: the cabinet the server gave it, that of the nearest element that has
   * one; the reviewer sees it.
   */
  cabinet: z.string().nullable().default(null),
});
export type AsBuiltEdit = z.infer<typeof AsBuiltEditSchema>;

/**
 * Approved As-Built state of one feature that differs from the design (an approved edit exists)
 * or was added. A feature absent from this list is As-Built = design.
 */
export const AsBuiltFeatureStateSchema = z.object({
  featureId: z.uuid(),
  featureType: FeatureTypeSchema,
  added: z.boolean(),
  geometry: DrawnGeometrySchema,
  /** Approved route length in metres (ST_Length, 3 dp); null for points. */
  lengthM: DecimalStringSchema.nullable(),
  /** Approved As-Built label; null when never changed (the design text applies). */
  label: z.string().nullable(),
  geometryVersion: z.number().int().min(0),
  labelVersion: z.number().int().min(0),
  // ---- ADR-097: the element's data; absent from an older server ----
  dataVersion: z.number().int().min(0).default(0),
  cancelled: z.boolean().default(false),
  convertedTo: AsBuiltConvertTypeSchema.nullable().default(null),
  /** The values in force that differ from the design. */
  changes: ElementChangesSchema.nullable().default(null),
  layer: z.string().nullable().default(null),
  cabinet: z.string().nullable().default(null),
});
export type AsBuiltFeatureState = z.infer<typeof AsBuiltFeatureStateSchema>;

// ---------------------------------------------------------------------------------------------
// Web review (approve / reject each edit)

export const AsBuiltEditListQuerySchema = z.object({
  status: AsBuiltEditStatusSchema.optional(),
  featureId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(ASBUILT_LIMITS.maxListPage).default(50),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
});
export type AsBuiltEditListQuery = z.infer<typeof AsBuiltEditListQuerySchema>;

export const AsBuiltEditListResponseSchema = z.object({
  items: z.array(AsBuiltEditSchema),
  total: z.number().int().min(0),
});
export type AsBuiltEditListResponse = z.infer<typeof AsBuiltEditListResponseSchema>;

/** What the comparison view draws: design (dashed) under the approved state and the proposal. */
export const AsBuiltEditDetailSchema = z.object({
  edit: AsBuiltEditSchema,
  crsEpsg: z.number().int(),
  /** The feature in the edit's design revision; null for an added feature. */
  design: z
    .object({
      revisionId: z.uuid(),
      code: z.string().nullable(),
      layer: z.string(),
      geometry: DrawnGeometrySchema,
      lengthM: DecimalStringSchema.nullable(),
    })
    .nullable(),
  /** Approved As-Built state now; null when nothing is approved for this feature yet. */
  current: AsBuiltFeatureStateSchema.nullable(),
  /** True when the edit is pending and its base version is still the current one. */
  approvable: z.boolean(),
});
export type AsBuiltEditDetail = z.infer<typeof AsBuiltEditDetailSchema>;

export const RejectAsBuiltEditRequestSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(1)
    .max(ASBUILT_LIMITS.reviewReasonMaxLength)
    .refine((value) => !TEXT_CONTROL_CHARS.test(value), 'Control characters'),
});
export type RejectAsBuiltEditRequest = z.infer<typeof RejectAsBuiltEditRequestSchema>;

/**
 * Reasons in `details.reason` of a refused review:
 * - 409 CONFLICT `NOT_PENDING`: already approved or rejected (a review is final).
 * - 409 CONFLICT `STALE_BASE`: another edit of this feature was approved since this one was drawn.
 * - 403 FORBIDDEN `SELF_REVIEW`: the reviewer recorded the edit.
 * - 409 CONFLICT `ELEMENT_HAS_WORK` (ADR-097): approving a cancel, or rejecting a new element, while
 *   work that is not rejected is recorded on it.
 * - 409 CONFLICT `BOX_HAS_INSTALLATIONS` (ADR-097): approving «رينج» on a box with installations.
 */
export const ASBUILT_REVIEW_REFUSALS = [
  'NOT_PENDING',
  'STALE_BASE',
  'SELF_REVIEW',
  'ELEMENT_HAS_WORK',
  'BOX_HAS_INSTALLATIONS',
] as const;
export type AsBuiltReviewRefusal = (typeof ASBUILT_REVIEW_REFUSALS)[number];

// ---------------------------------------------------------------------------------------------
// Approved lengths (read model for Phase 5 quantities)

export const AsBuiltRouteLengthSchema = z.object({
  featureId: z.uuid(),
  code: z.string().nullable(),
  added: z.boolean(),
  /** Design length in the latest published revision; null for an added route. */
  designLengthM: DecimalStringSchema.nullable(),
  /** The length quantities must use: approved As-Built if any, otherwise the design length. */
  lengthM: DecimalStringSchema,
  source: z.enum(['design', 'asbuilt']),
  geometryVersion: z.number().int().min(0),
});
export type AsBuiltRouteLength = z.infer<typeof AsBuiltRouteLengthSchema>;

export const AsBuiltLengthsResponseSchema = z.object({
  /** The General revision published last, or null when nothing is published (then `routes` is empty). */
  revisionId: z.uuid().nullable(),
  /** ADR-049 part B: the latest published revision of EVERY General drawing, the sources of `routes`. */
  revisionIds: z.array(z.uuid()).default([]),
  routes: z.array(AsBuiltRouteLengthSchema),
});
export type AsBuiltLengthsResponse = z.infer<typeof AsBuiltLengthsResponseSchema>;

export const AsBuiltStateResponseSchema = z.object({
  revisionId: z.uuid().nullable(),
  /** ADR-049 part B: the latest published revision of every General drawing. */
  revisionIds: z.array(z.uuid()).default([]),
  crsEpsg: z.number().int(),
  features: z.array(AsBuiltFeatureStateSchema),
});
export type AsBuiltStateResponse = z.infer<typeof AsBuiltStateResponseSchema>;

// ---------------------------------------------------------------------------------------------
// DXF export (CAD worker)

export const ASBUILT_EXPORT_STATUSES = ['queued', 'processing', 'done', 'failed'] as const;
export const AsBuiltExportStatusSchema = z.enum(ASBUILT_EXPORT_STATUSES);
export type AsBuiltExportStatus = z.infer<typeof AsBuiltExportStatusSchema>;

/**
 * POST …/asbuilt/exports: the drawing to write (ADR-097), General or Secondary. Without `drawingId`
 * the General of `siteId` (ADR-049 part B), else the General published last.
 */
export const AsBuiltExportQuerySchema = z.object({
  siteId: z.uuid().optional(),
  drawingId: z.uuid().optional(),
});
export type AsBuiltExportQuery = z.infer<typeof AsBuiltExportQuerySchema>;

export const AsBuiltExportSchema = z.object({
  id: z.uuid(),
  revisionId: z.uuid(),
  /** ADR-097: the drawing the file is of. */
  drawing: z.object({
    drawingId: z.uuid(),
    siteName: z.string().nullable(),
    kind: DrawingKindSchema,
    ordinal: z.number().int().min(1),
    revNo: z.number().int().min(1),
  }),
  status: AsBuiltExportStatusSchema,
  requestedBy: z.uuid(),
  requestedAt: z.iso.datetime({ offset: true }),
  finishedAt: z.iso.datetime({ offset: true }).nullable(),
  /** Counts written by the worker; null until done. */
  stats: z
    .object({
      designFeatures: z.number().int().min(0),
      editedFeatures: z.number().int().min(0),
      addedFeatures: z.number().int().min(0),
    })
    .nullable(),
  sizeBytes: z.number().int().min(0).nullable(),
  /** Error code when failed (e.g. NO_PUBLISHED_REVISION, MAX_ATTEMPTS_EXCEEDED). */
  error: z.string().nullable(),
});
export type AsBuiltExport = z.infer<typeof AsBuiltExportSchema>;

export const AsBuiltExportListResponseSchema = z.object({ items: z.array(AsBuiltExportSchema) });
export type AsBuiltExportListResponse = z.infer<typeof AsBuiltExportListResponseSchema>;
