import { z } from 'zod';
import { Decimal4StringSchema, DecimalStringSchema } from '../common/decimal.js';
import { DateInputSchema, freeText } from '../common/safe-input.js';
import { SCOPE_MAX_LENGTH, scopeKeyOf } from '../contractors/contractor.schemas.js';
import { FeatureTypeSchema } from '../design/feature-types.js';
import { WorkTypeSchema } from '../work-orders/work-order.schemas.js';
import { EXECUTION_LIMITS } from './execution.constants.js';
import {
  InstalledMaterialSchema,
  RecordedMaterialsSchema,
} from '../materials/installed-materials.js';
import { OdfPortsSchema } from '../materials/odf-ports.js';
import { LinePartSchema } from './line-part.schemas.js';
import { LineReviewStatusSchema } from './line-review.schemas.js';
import { LineDimensionsSchema, sameQuantity, volumeOf } from './element-groups.js';

/**
 * Execution updates recorded by supervisors on the mobile app (Phase 3, ADR-024).
 *
 * Every write travels as an operation with a client-generated `clientOpId` (UUID). The server
 * stores the first copy and answers every resend of the same id with the stored result, so a
 * device may retry forever without creating duplicates. Updates are immutable once recorded.
 */

/** Quantities are exact decimal strings (never floats) and strictly positive. */
const PositiveQuantitySchema = Decimal4StringSchema.refine(
  (value) => !/^0(\.0+)?$/.test(value),
  'Quantity must be greater than zero',
);

/** Step 2 (work items) or step 3 (materials) of the update tool. */
export const UPDATE_LINE_ROLES = ['work', 'material'] as const;
export const UpdateLineRoleSchema = z.enum(UPDATE_LINE_ROLES);
export type UpdateLineRole = z.infer<typeof UpdateLineRoleSchema>;

/**
 * Who did the work of a work line (ADR-052, subcontractors part 2): a contractor line of the
 * work order (`contractor_lines.id`: one contractor on one work-order line and one scope), or the
 * company's own crew («الشركة نفسها», always offered). Material lines carry no performer: they are
 * recorded on the update's work as a whole (owner 2026-11-21).
 *
 * ADR-083 (owner «المشرف يختار الجزء», 2026-12-23): on a work-order line its contractors split by
 * scope (تركيب / لحام …), the own crew names the part it did: one of the scopes of that line, as
 * written there. Absent on a line that is not split (and from a phone built before ADR-083).
 */
export const LINE_PERFORMER_KINDS = ['contractor', 'self'] as const;
export const LinePerformerSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('contractor'), contractorLineId: z.uuid() }),
  z.object({
    kind: z.literal('self'),
    scope: z.string().trim().min(1).max(SCOPE_MAX_LENGTH).optional(),
  }),
]);
export type LinePerformer = z.infer<typeof LinePerformerSchema>;

/**
 * Key of a performer inside one update: the contractor line id, `self`, or `self:<scope key>` for
 * the own crew on one part of a split line (ADR-083), so it may record each part once.
 */
export function performerKeyOf(performer: LinePerformer | null): string {
  if (performer === null) return '-';
  if (performer.kind === 'contractor') return performer.contractorLineId;
  const part = scopeKeyOf(performer.scope);
  return part === null ? 'self' : `self:${part}`;
}

/**
 * ADR-083: how «الشركة نفسها» is offered on a work-order line, from the line's contractor lines:
 * once per scope when its contractors split it by scope (first writing of each scope, in the
 * contractors' order), else once for the whole line.
 */
export function ownCrewPerformers(
  contractors: readonly { scope: string | null }[],
): LinePerformer[] {
  const parts = new Map<string, string>();
  for (const { scope } of contractors) {
    const key = scopeKeyOf(scope);
    if (key !== null && scope !== null && !parts.has(key)) parts.set(key, scope.trim());
  }
  if (parts.size === 0) return [{ kind: 'self' }];
  return [...parts.values()].map((scope) => ({ kind: 'self', scope }));
}

export const UpdateLineInputSchema = z.object({
  workOrderItemId: z.uuid(),
  quantity: PositiveQuantitySchema,
  role: UpdateLineRoleSchema,
  /**
   * Required on a `work` line, `null` on a `material` line. One work-order line may appear on
   * several work lines of the same update, once per performer (split between contractors).
   */
  performer: LinePerformerSchema.nullable().default(null),
  /**
   * ADR-056: length × width × depth typed by the supervisor on a digging m3 line (the catalog says
   * which lines: `needsDimensions`). `quantity` must equal `volumeOf(dimensions)`. Null elsewhere.
   */
  dimensions: LineDimensionsSchema.nullable().default(null),
  /** ADR-066: the materials installed with this works line; absent = none (an older phone) and on a `material` line. */
  materials: RecordedMaterialsSchema.optional(),
  /**
   * ADR-085: where the box's cable lands in the cabinet, typed by the supervisor (`odf-ports.ts`);
   * absent or empty = none. Only on a box line that records them (`recordsOdfPorts`).
   */
  odfPorts: OdfPortsSchema.optional(),
  /**
   * ADR-097: which part of the route the work was done on. Only on a route's works line; absent
   * from an older phone (the update then carries PART_MISSING).
   */
  part: LinePartSchema.nullable().optional(),
});
export type UpdateLineInput = z.infer<typeof UpdateLineInputSchema>;

/** WGS 84 fix as reported by the device; the server converts it to the project CRS. */
export const GpsFixSchema = z.object({
  lon: z.number().min(-180).max(180),
  lat: z.number().min(-90).max(90),
  accuracyM: z.number().min(0).max(100_000).nullable(),
  /** Device clock at the fix. */
  at: z.iso.datetime({ offset: true }),
});
export type GpsFix = z.infer<typeof GpsFixSchema>;

export const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;
export const PHOTO_CONTENT_TYPES = ['image/jpeg'] as const;

/** Requirement keys are opaque until Phase 2 `type_rules` define them; `general` is any photo. */
export const PhotoRequirementKeySchema = z
  .string()
  .regex(/^[a-z0-9_]{1,64}$/, 'Expected a lower-case key');

export const PhotoMetaSchema = z.object({
  /** Client-generated id; also the resumable-upload id. */
  photoId: z.uuid(),
  requirementKey: PhotoRequirementKeySchema,
  sha256: z.string().regex(SHA256_HEX_PATTERN, 'Expected a lower-case sha256 hex digest'),
  sizeBytes: z.number().int().min(1).max(EXECUTION_LIMITS.maxPhotoBytes),
  contentType: z.enum(PHOTO_CONTENT_TYPES),
  takenAt: z.iso.datetime({ offset: true }),
  gps: GpsFixSchema.nullable(),
});
export type PhotoMeta = z.infer<typeof PhotoMetaSchema>;

/** Warnings the device showed and the supervisor accepted before saving. */
export const CLIENT_WARNINGS = ['GPS_FAR', 'GPS_UNAVAILABLE', 'ITEM_OVERRUN'] as const;
export const ClientWarningSchema = z.enum(CLIENT_WARNINGS);
export type ClientWarning = z.infer<typeof ClientWarningSchema>;

export const RecordUpdatePayloadSchema = z
  .object({
    /**
     * The tapped element. ADR-056: null for the «التخطيط» button of a drawing, which records on
     * the drawing itself (`drawingId`), not on an element.
     */
    featureId: z.uuid().nullable(),
    /** Required when `featureId` is null: the published drawing whose «التخطيط» button was used. */
    drawingId: z.uuid().nullable().default(null),
    /** The published revision the supervisor was looking at. */
    designRevisionId: z.uuid(),
    /** Step 1, activity: the work type of ADR-016 until Phase 2 adds activity categories. */
    workType: WorkTypeSchema,
    lines: z.array(UpdateLineInputSchema).min(1).max(EXECUTION_LIMITS.maxLinesPerUpdate),
    label: freeText(EXECUTION_LIMITS.labelMaxLength).nullable(),
    note: freeText(EXECUTION_LIMITS.noteMaxLength).nullable(),
    gps: GpsFixSchema.nullable(),
    photos: z.array(PhotoMetaSchema).min(1).max(EXECUTION_LIMITS.maxPhotosPerUpdate),
    acknowledgedWarnings: z.array(ClientWarningSchema).max(CLIENT_WARNINGS.length),
    /**
     * ADR-057: the day the work was done (Africa/Cairo), chosen by the supervisor: today or any
     * earlier day. Null only from phones built before ADR-057 (then the Cairo day of `capturedAt`).
     */
    workDate: DateInputSchema.nullable().default(null),
  })
  .superRefine((payload, ctx) => {
    const photoIds = new Set(payload.photos.map((photo) => photo.photoId));
    if (photoIds.size !== payload.photos.length) {
      ctx.addIssue({ code: 'custom', path: ['photos'], message: 'Duplicate photoId' });
    }
    if (payload.featureId === null && payload.drawingId === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['drawingId'],
        message: 'An update without an element needs its drawing',
      });
    }
    if (payload.featureId !== null && payload.drawingId !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['drawingId'],
        message: 'An element update carries no drawing',
      });
    }
    payload.lines.forEach((line, index) => {
      if (line.dimensions !== null) {
        if (line.role !== 'work') {
          ctx.addIssue({
            code: 'custom',
            path: ['lines', index, 'dimensions'],
            message: 'Only a work line carries dimensions',
          });
        } else if (!sameQuantity(line.quantity, volumeOf(line.dimensions))) {
          ctx.addIssue({
            code: 'custom',
            path: ['lines', index, 'quantity'],
            message: 'The quantity must be length × width × depth',
          });
        }
      }
      if (line.role === 'material' && (line.materials ?? []).length > 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['lines', index, 'materials'],
          message: 'Only a work line carries materials',
        });
      }
      if (line.role === 'material' && (line.odfPorts ?? []).length > 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['lines', index, 'odfPorts'],
          message: 'Only a work line carries ODF ports',
        });
      }
      if (line.part && (line.role !== 'work' || payload.featureId === null)) {
        ctx.addIssue({
          code: 'custom',
          path: ['lines', index, 'part'],
          message: 'Only a work line of an element carries a part',
        });
      }
      if (line.role === 'work' && line.performer === null) {
        ctx.addIssue({
          code: 'custom',
          path: ['lines', index, 'performer'],
          message: 'A work line needs its contractor or «self»',
        });
      }
      if (line.role === 'material' && line.performer !== null) {
        ctx.addIssue({
          code: 'custom',
          path: ['lines', index, 'performer'],
          message: 'A material line carries no contractor',
        });
      }
    });
    const lineKeys = new Set(
      payload.lines.map(
        (line) => `${line.role}:${line.workOrderItemId}:${performerKeyOf(line.performer)}`,
      ),
    );
    if (lineKeys.size !== payload.lines.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['lines'],
        message: 'Duplicate item and performer in the same step',
      });
    }
  });
export type RecordUpdatePayload = z.infer<typeof RecordUpdatePayloadSchema>;

export const UPDATE_STATUSES = ['pending', 'approved', 'rejected'] as const;
export const UpdateStatusSchema = z.enum(UPDATE_STATUSES);
export type UpdateStatus = z.infer<typeof UpdateStatusSchema>;

/**
 * Server-computed flags for QC (never a rejection, ADR-024):
 * - CLOCK_AHEAD: capturedAt is later than the server's receipt time plus the skew tolerance.
 * - CLOCK_BEHIND: capturedAt is earlier than the publication of the revision the device used.
 * - GPS_FAR / GPS_MISSING: the fix is farther than the warning distance from the feature, or absent.
 * - ITEM_OVERRUN: recorded quantity (all non-rejected updates) now exceeds the work-order quantity.
 * - REVISION_OUTDATED: a newer revision was published before the update was received.
 * - FEATURE_REMOVED: the feature is not in the latest published revision.
 * - PART_MISSING (ADR-097): work on a route with no part marked (an older phone).
 * - PART_OFF_ROUTE (ADR-097): a marked point is off every shape the route has had.
 * - CIVIL_NOT_FINISHED (ADR-097): installations on a way or element whose civil is not finished.
 */
export const UPDATE_FLAGS = [
  'CLOCK_AHEAD',
  'CLOCK_BEHIND',
  'GPS_FAR',
  'GPS_MISSING',
  'ITEM_OVERRUN',
  'REVISION_OUTDATED',
  'FEATURE_REMOVED',
  'PART_MISSING',
  'PART_OFF_ROUTE',
  'CIVIL_NOT_FINISHED',
] as const;
/** The flags phones built before ADR-097 know: the pull sends them no other (see `asBuilt=2`). */
export const UPDATE_FLAGS_BEFORE_097: readonly string[] = UPDATE_FLAGS.slice(0, 7);
export const UpdateFlagSchema = z.enum(UPDATE_FLAGS);
export type UpdateFlag = z.infer<typeof UpdateFlagSchema>;

/**
 * ADR-071 (mobile M2): a material of a works line as the phone reads it in the pull, to correct a
 * returned line (`id` keeps it, a material left out is removed).
 */
export const SyncLineMaterialSchema = InstalledMaterialSchema.pick({
  id: true,
  name: true,
  unit: true,
  kind: true,
  main: true,
  quantity: true,
  details: true,
});
export type SyncLineMaterial = z.infer<typeof SyncLineMaterialSchema>;

/**
 * ADR-071 (mobile M2): the review of one line as the phone reads it in the pull. Every decision
 * and correction bumps the update's `sync_seq`, so the phone pulls it again.
 */
export const UpdateLineReviewSchema = z.object({
  /** The line's number in its update (1..n), for a correction. */
  lineNo: z.number().int().min(1),
  status: LineReviewStatusSchema,
  /** The quantity in force: the recorded one, or the last correction. */
  quantity: DecimalStringSchema,
  /** Decisions on the line so far; a correction sends it back (`expectedDecisionCount`). */
  decisionCount: z.number().int().min(0),
  correctionCount: z.number().int().min(0),
  /** The reason of the decision in force (reject / return), else null. */
  reason: z.string().nullable(),
  /** ADR-066: the materials in force of a works line (none on a material line). */
  materials: z.array(SyncLineMaterialSchema),
  /** ADR-085: the ODF ports in force of a box line; absent from an older server. */
  odfPorts: OdfPortsSchema.default([]),
  /** ADR-097: the part in force (a correction may change it); null = none marked. */
  part: LinePartSchema.nullable().default(null),
});
export type UpdateLineReview = z.infer<typeof UpdateLineReviewSchema>;

export const UpdateLineSchema = z.object({
  workOrderItemId: z.uuid(),
  quantity: DecimalStringSchema,
  role: UpdateLineRoleSchema,
  /** null on material lines and on work lines recorded before ADR-052 (trial data). */
  performer: LinePerformerSchema.nullable().default(null),
  /** ADR-056: the typed dimensions of a digging m3 line; null elsewhere. */
  dimensions: LineDimensionsSchema.nullable().default(null),
  /** ADR-097: the part recorded with the line; null = none marked. */
  part: LinePartSchema.nullable().default(null),
  /** ADR-071: the line's review; absent from older servers and in a phone's older copies. */
  review: UpdateLineReviewSchema.optional(),
});

export const UpdatePhotoStateSchema = z.object({
  photoId: z.uuid(),
  requirementKey: z.string(),
  sizeBytes: z.number().int(),
  /** true once the full file arrived and its sha256 matched. */
  stored: z.boolean(),
});

export const ExecutionUpdateSchema = z.object({
  id: z.uuid(),
  clientOpId: z.uuid(),
  /** Null for a «التخطيط» update recorded on the drawing (ADR-056). */
  featureId: z.uuid().nullable(),
  featureType: FeatureTypeSchema.nullable(),
  /** Set on a «التخطيط» update (ADR-056); null on an element update. */
  drawingId: z.uuid().nullable().default(null),
  designRevisionId: z.uuid(),
  userId: z.uuid(),
  deviceId: z.uuid(),
  workType: WorkTypeSchema,
  status: UpdateStatusSchema,
  lines: z.array(UpdateLineSchema),
  label: z.string().nullable(),
  note: z.string().nullable(),
  /** Device clock (may be wrong; see flags). */
  capturedAt: z.iso.datetime({ offset: true }),
  /**
   * ADR-057: the day the work was done (Africa/Cairo); the contractor price follows it. The server
   * always sends it; null only in updates a phone stored before ADR-057.
   */
  workDate: z.iso.date().nullable().default(null),
  /** Server clock; the only time used for ordering. */
  receivedAt: z.iso.datetime({ offset: true }),
  gpsDistanceM: DecimalStringSchema.nullable(),
  flags: z.array(UpdateFlagSchema),
  reviewReason: z.string().nullable(),
  photos: z.array(UpdatePhotoStateSchema),
});
export type ExecutionUpdate = z.infer<typeof ExecutionUpdateSchema>;
