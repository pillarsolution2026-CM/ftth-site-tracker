import { z } from 'zod';
import { DrawingKindSchema } from '../cad/drawing-kind.schemas.js';
import { DecimalStringSchema } from '../common/decimal.js';
import { RouteEndsSchema } from '../design/element-name.js';
import { FeatureTypeSchema } from '../design/feature-types.js';
import { WorkTypeSchema } from '../work-orders/work-order.schemas.js';
import { LineDimensionsSchema } from './element-groups.js';
import { UpdateFlagSchema, UpdateLineRoleSchema, UpdateStatusSchema } from './execution.schemas.js';
import { LinePartSchema } from './line-part.schemas.js';
import { LineReviewStateSchema, LineReviewStatusSchema } from './line-review.schemas.js';
import { OdfPortsSchema } from '../materials/odf-ports.js';
import {
  InstalledMaterialSchema,
  OfferedMaterialSchema,
} from '../materials/installed-materials.js';

/**
 * Read-only web list of the execution updates recorded on the phones (ADR-059). Every name the
 * page shows (site, drawing, element code, line, contractor, supervisor) is resolved by the
 * server; nothing here changes an update.
 */

/** technical: rows of one page of the web list. */
export const UPDATE_LIST_MAX_PAGE = 100;

export const UpdateListQuerySchema = z.object({
  status: UpdateStatusSchema.optional(),
  /**
   * ADR-063: updates with at least one line in this review state (the QC inbox uses `pending`;
   * a supervisor looks for `returned`).
   */
  lineStatus: LineReviewStatusSchema.optional(),
  siteId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(UPDATE_LIST_MAX_PAGE).default(50),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
});
export type UpdateListQuery = z.infer<typeof UpdateListQuerySchema>;

/** Who did a work line: a contractor (by name and scope) or the company itself; null on materials. */
export const UpdateListPerformerSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('contractor'),
    contractorName: z.string(),
    scope: z.string().nullable(),
  }),
  /** ADR-083: `scope` = the part of a split line the own crew did; null on a line not split. */
  z.object({ kind: z.literal('self'), scope: z.string().nullable().default(null) }),
]);
export type UpdateListPerformer = z.infer<typeof UpdateListPerformerSchema>;

export const UpdateListLineSchema = z.object({
  /** ADR-063: the line number inside its update (the key of review decisions). */
  lineNo: z.number().int().min(1).default(1),
  role: UpdateLineRoleSchema,
  workOrderNumber: z.string(),
  itemCode: z.string(),
  itemDescription: z.string(),
  unit: z.string(),
  quantity: DecimalStringSchema,
  dimensions: LineDimensionsSchema.nullable(),
  performer: UpdateListPerformerSchema.nullable(),
  /**
   * ADR-063: the line's review state (status, quantity in force, history, `inCertificate`).
   * `quantity` above stays the recorded one; `review.quantity` is the one in force.
   */
  review: LineReviewStateSchema.nullable().default(null),
  /**
   * ADR-063: what the caller may do on this line — `review` (QC / PM / admin, not in a
   * certificate) and `correct` (the supervisor who recorded it, line returned).
   */
  canReview: z.boolean().default(false),
  canCorrect: z.boolean().default(false),
  /** Works main group of the line (ADR-048); null when ungrouped. */
  mainGroup: z.string().nullable().default(null),
  /** ADR-066: the materials of a works line, removed ones out, in recording order. */
  materials: z.array(InstalledMaterialSchema).default([]),
  /** Materials are offered under this line and none is recorded: a warning to the reviewer. */
  materialsMissing: z.boolean().default(false),
  /** What a correction may add; empty unless `canCorrect`. */
  offeredMaterials: z.array(OfferedMaterialSchema).default([]),
  /** ADR-085: the ODF ports in force of a box line. */
  odfPorts: OdfPortsSchema.default([]),
  /** ADR-085: the line records the box's ODF ports (a correction shows the editor). */
  recordsOdfPorts: z.boolean().default(false),
  /** ADR-097: the part of the route in force; null = none marked, or not a route. */
  part: LinePartSchema.nullable().default(null),
});
export type UpdateListLine = z.infer<typeof UpdateListLineSchema>;

export const UpdateListPhotoSchema = z.object({
  photoId: z.uuid(),
  requirementKey: z.string(),
  /** false while the phone is still sending it (no image to show yet). */
  stored: z.boolean(),
});
export type UpdateListPhoto = z.infer<typeof UpdateListPhotoSchema>;

/** The raw GPS fix of the update (WGS84, display only) and its accuracy. */
export const UpdateListGpsSchema = z.object({
  lat: z.number(),
  lon: z.number(),
  accuracyM: z.number().nullable(),
});
export type UpdateListGps = z.infer<typeof UpdateListGpsSchema>;

export const UpdateListItemSchema = z.object({
  id: z.uuid(),
  status: UpdateStatusSchema,
  workType: WorkTypeSchema,
  /** Null on a «التخطيط» update recorded on the drawing (ADR-056). */
  featureId: z.uuid().nullable(),
  featureType: FeatureTypeSchema.nullable(),
  /** The element's code or name in the drawing (a cabinet's name); null when it has none. */
  featureCode: z.string().nullable(),
  /** ADR-091: a route's design length (m) and the codes at its ends, which name it. */
  featureLengthM: DecimalStringSchema.nullable().optional(),
  routeEnds: RouteEndsSchema.optional(),
  siteId: z.uuid().nullable(),
  siteName: z.string().nullable(),
  /** ADR-097: the drawing it is recorded on, for the page that draws it; absent: older server. */
  drawingId: z.uuid().optional(),
  drawingKind: DrawingKindSchema,
  drawingOrdinal: z.number().int(),
  revNo: z.number().int(),
  supervisorName: z.string(),
  /** ADR-057 (Africa/Cairo day); null only on updates stored before it. */
  workDate: z.iso.date().nullable(),
  capturedAt: z.iso.datetime({ offset: true }),
  receivedAt: z.iso.datetime({ offset: true }),
  gps: UpdateListGpsSchema.nullable(),
  gpsDistanceM: DecimalStringSchema.nullable(),
  flags: z.array(UpdateFlagSchema),
  label: z.string().nullable(),
  note: z.string().nullable(),
  reviewReason: z.string().nullable(),
  lines: z.array(UpdateListLineSchema),
  photos: z.array(UpdateListPhotoSchema),
  /** ADR-066: the element belongs to a cabinet (`materialDetailRule`). */
  hasCabinet: z.boolean().default(false),
});
export type UpdateListItem = z.infer<typeof UpdateListItemSchema>;

export const UpdateListSiteSchema = z.object({ id: z.uuid(), name: z.string() });

export const UpdateListResponseSchema = z.object({
  items: z.array(UpdateListItemSchema),
  total: z.number().int().min(0),
  /** Sites that have updates in the caller's reach (for the site filter). */
  sites: z.array(UpdateListSiteSchema),
});
export type UpdateListResponse = z.infer<typeof UpdateListResponseSchema>;
