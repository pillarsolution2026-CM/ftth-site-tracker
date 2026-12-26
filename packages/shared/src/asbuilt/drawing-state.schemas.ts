import { z } from 'zod';
import { TextRoleSchema } from '../cad/text-roles.js';
import { DecimalStringSchema } from '../common/decimal.js';
import { ProjectXYSchema } from '../common/project-xy.js';
import { ItemGroupSchema } from '../contracts/item-groups.js';
import {
  FeatureTypeSchema,
  ItemStatusSchema,
  PointFeatureTypeSchema,
} from '../design/feature-types.js';
import { SingleStartSchema } from '../design/feature-reading.schemas.js';
import { ElementStageTickSchema } from '../execution/element-state.schemas.js';
import { LineDimensionsSchema } from '../execution/element-groups.js';
import { LinePartSchema } from '../execution/line-part.schemas.js';
import { MaterialKindSchema, MaterialSpecsSchema } from '../materials/material-rules.js';
import { WorkTypeSchema } from '../work-orders/work-order.schemas.js';
import {
  AsBuiltEditSchema,
  AsBuiltFeatureStateSchema,
  AsBuiltGeometrySchema,
} from './asbuilt.schemas.js';

/**
 * What the As-Built drawing of one published drawing is made of (ADR-097): the design as drawn, the
 * approved and waiting changes, the work recorded on it and the ticks. One answer for the web and
 * the phone (which keeps it to draw offline and adds its own unsent work). `buildDrawingState` turns
 * it into the drawing; nothing here is a total.
 *
 * GET /projects/:projectId/asbuilt/drawings/:drawingId/state (web)
 * GET /projects/:projectId/sync/drawings/:drawingId/state (phone, the caller's sites)
 */

export const DrawingElementSchema = z.object({
  id: z.uuid(),
  type: FeatureTypeSchema,
  /** `design`: of the published revision; `added`: drawn by the supervisor in the As-Built. */
  origin: z.enum(['design', 'added']),
  /** An added element whose edit is not approved yet. */
  pendingAdd: z.boolean(),
  /** Work is recorded on it, but the published revision no longer has it. */
  removed: z.boolean().default(false),
  /** As the design has it (an added element: as the supervisor wrote it). */
  code: z.string().nullable(),
  layer: z.string(),
  geometry: AsBuiltGeometrySchema,
  /** Corners of what the symbol draws, when kept (ADR-082). */
  area: z.array(ProjectXYSchema).nullable(),
  /** Drawn length of a route. */
  lengthM: DecimalStringSchema.nullable(),
  status: ItemStatusSchema,
  /** The mapping rule's kind («144», «HH-II»), or the type the drawing writes on it. */
  kind: z.string().nullable(),
  /** The cabinet it belongs to, as written; null = none (a General, or outside every zone). */
  cabinet: z.string().nullable(),
  // ---- a route ----
  ways: z.number().int().nullable(),
  ductSize: z.string().nullable(),
  /** The length written on the drawing: it is the As-Plan length (ADR-040). */
  writtenLengthM: DecimalStringSchema.nullable(),
  /** Spare singles written at a bundle's end. */
  spares: z.number().int().min(0).nullable(),
  /** A single: where it starts; null = the marks do not say; absent = the marks were not read. */
  start: SingleStartSchema.nullable().optional(),
  // ---- the cable written on a route or for a box ----
  cableCores: z.number().int().nullable(),
  cableLengthM: DecimalStringSchema.nullable(),
  /** Every entity of the original drawing that draws it, and the texts linked to it. */
  handles: z.array(z.string()),
  textHandles: z.array(z.string()),
  /** Which of those texts says what (ADR-041); absent when the drawing's texts have no roles. */
  textRoles: z.partialRecord(TextRoleSchema, z.array(z.string())).optional(),
});
export type DrawingElement = z.infer<typeof DrawingElementSchema>;

/** One material of a works line, with what its name says (ADR-065). */
export const WorkMaterialSchema = z.object({
  name: z.string(),
  unit: z.string(),
  quantity: DecimalStringSchema,
  kind: MaterialKindSchema.nullable(),
  specs: MaterialSpecsSchema.nullable(),
});

/** A works line in force on an element: a rejected line is not sent. */
export const RecordedWorkSchema = z.object({
  /** `updateId:lineNo`; the phone's unsent lines have their operation id. */
  key: z.string(),
  featureId: z.uuid(),
  workOrderItemId: z.uuid(),
  status: z.enum(['pending', 'returned', 'approved']),
  /** Not sent to the server yet (the phone only). */
  unsent: z.boolean().default(false),
  workType: WorkTypeSchema,
  group: ItemGroupSchema.nullable(),
  description: z.string(),
  unit: z.string(),
  quantity: DecimalStringSchema,
  dimensions: LineDimensionsSchema.nullable(),
  part: LinePartSchema.nullable(),
  /** ADR-083: the part of a split work-order line it did (its scope key); null = the whole line. */
  scope: z.string().nullable(),
  materials: z.array(WorkMaterialSchema),
});
export type RecordedWork = z.infer<typeof RecordedWorkSchema>;

/** A layer the supervisor may add an element on (the drawing's own mapping). */
export const DrawingLayerSchema = z.object({
  layer: z.string(),
  type: z.union([z.literal('route'), PointFeatureTypeSchema]),
  ways: z.number().int().nullable(),
  kind: z.string().nullable(),
  status: ItemStatusSchema,
});
export type DrawingLayer = z.infer<typeof DrawingLayerSchema>;

/** The number an element got in a client certificate (ADR-097). */
export const BuiltNumberSchema = z.object({
  featureId: z.uuid(),
  /** As written («1-4/3», «R2»). */
  code: z.string(),
});
export type BuiltNumber = z.infer<typeof BuiltNumberSchema>;

export const DrawingStateSourceSchema = z.object({
  serverTime: z.iso.datetime({ offset: true }),
  drawing: z.object({
    drawingId: z.uuid(),
    siteId: z.uuid().nullable(),
    siteName: z.string().nullable(),
    kind: z.enum(['general', 'secondary']),
    ordinal: z.number().int().min(1),
  }),
  revision: z.object({ id: z.uuid(), revNo: z.number().int().min(1) }),
  crsEpsg: z.number().int(),
  elements: z.array(DrawingElementSchema),
  /** Approved As-Built state of the drawing's elements that differ from the design. */
  approved: z.array(AsBuiltFeatureStateSchema),
  /** Edits waiting for review, in the order they were received. */
  pending: z.array(AsBuiltEditSchema),
  work: z.array(RecordedWorkSchema),
  /** ADR-083: the scopes of each work-order line its contractors split. */
  splitItems: z.array(z.object({ workOrderItemId: z.uuid(), scopes: z.array(z.string()).min(1) })),
  ticks: z.array(ElementStageTickSchema),
  numbers: z.array(BuiltNumberSchema),
  layers: z.array(DrawingLayerSchema),
});
export type DrawingStateSource = z.infer<typeof DrawingStateSourceSchema>;

/** The site's published drawings, for the picker of the As-Built page. */
export const AsBuiltDrawingListResponseSchema = z.object({
  items: z.array(
    z.object({
      drawingId: z.uuid(),
      siteId: z.uuid().nullable(),
      siteName: z.string().nullable(),
      kind: z.enum(['general', 'secondary']),
      ordinal: z.number().int().min(1),
      revisionId: z.uuid(),
      revNo: z.number().int().min(1),
      cadFileId: z.uuid(),
    }),
  ),
});
export type AsBuiltDrawingListResponse = z.infer<typeof AsBuiltDrawingListResponseSchema>;
