import { z } from 'zod';
import { ProjectXYSchema } from '../common/project-xy.js';
import { FeatureTypeSchema } from '../design/feature-types.js';

/**
 * What the worker writes into a copy of the original drawing (ADR-097): the As-Built DXF of a whole
 * drawing, or the drawing of a client certificate, frozen with its version. Places are project-CRS
 * metres (the worker gives them back in drawing units); an entity of the original is named by its
 * handle. Everything the model does not name stays as it is in the file.
 *
 * The worker reads the entities it copies (`like`, `copyOf`, `replaces`) before it takes any out.
 */
export const DRAWING_EXPORT_FORMAT = 1;
/** Characters of one line of text; what is longer is cut, so a file is never refused for a name. */
export const DRAWING_EXPORT_TEXT_MAX = 250;

/** Layers of what the original has no layer for. */
export const DRAWING_EXPORT_LAYERS = {
  plan: 'ASBUILT_PLAN',
  cancelled: 'ASBUILT_CANCELLED',
  /** The new design dropped it although work is recorded on it. */
  removed: 'ASBUILT_REMOVED',
} as const;

/** Also `FIX-…` of a text a drawing correction added (40 characters). */
const Handle = z.string().min(1).max(64);
/** '' = an element of a phone built before ADR-097, which sent no layer. */
const Layer = z.string().max(255);

/**
 * - `strong`: as the original draws such an element;
 * - `faint`: the same, transparent: designed, not executed (or not in this certificate's part);
 * - `plan`: where the design had it: transparent and dashed, on its own layer;
 * - `cancelled` / `removed`: transparent and dashed, on their own layers, with their mark.
 */
export const ExportLookSchema = z.enum(['strong', 'faint', 'plan', 'cancelled', 'removed']);
export type ExportLook = z.infer<typeof ExportLookSchema>;

export const ExportLineSchema = z.object({
  elementId: z.uuid(),
  layer: Layer,
  /** The entity whose colour, linetype and width it takes; null = its layer's. */
  like: Handle.nullable(),
  points: z.array(ProjectXYSchema).min(2),
  look: ExportLookSchema,
});
export type ExportLine = z.infer<typeof ExportLineSchema>;

export const ExportSymbolSchema = z.object({
  elementId: z.uuid(),
  type: FeatureTypeSchema,
  layer: Layer,
  /** Entities copied from `at` of theirs to the new place; null = the worker's own symbol. */
  copyOf: z.object({ handles: z.array(Handle).min(1), at: ProjectXYSchema }).nullable(),
  at: ProjectXYSchema,
  look: ExportLookSchema,
});
export type ExportSymbol = z.infer<typeof ExportSymbolSchema>;

export const ExportMarkSchema = z.object({
  elementId: z.uuid(),
  /** As `SceneMark`: the ✕, the T end of a رينج, the dot of a connector, the end of a dug part. */
  kind: z.enum(['cancelled', 'ring', 'connector', 'dug_end', 'removed']),
  layer: Layer,
  like: Handle.nullable(),
  at: ProjectXYSchema,
  angleRad: z.number(),
  look: ExportLookSchema,
});
export type ExportMark = z.infer<typeof ExportMarkSchema>;

export const ExportTextSchema = z.object({
  elementId: z.uuid(),
  /** Latin and digits only, top to bottom. */
  lines: z.array(z.string().min(1).max(DRAWING_EXPORT_TEXT_MAX)).min(1),
  /**
   * Texts of the original it stands for; they are taken out. With as many of them as lines, each
   * line takes the place of its own; else the lines are stacked from the place of the first.
   */
  replaces: z.array(Handle),
  /** The text whose style, height, colour and layer it takes when it replaces none. */
  like: Handle.nullable(),
  layer: Layer,
  /** Its place when it replaces none: on a route (written along it), or a symbol (beside it). */
  at: ProjectXYSchema,
  angleRad: z.number(),
  beside: z.boolean(),
  look: ExportLookSchema,
});
export type ExportText = z.infer<typeof ExportTextSchema>;

export const DrawingExportModelSchema = z.object({
  format: z.literal(DRAWING_EXPORT_FORMAT),
  kind: z.enum(['asbuilt', 'certificate']),
  crsEpsg: z.number().int(),
  /** Layers that draw the network: what is on them goes, except `keep`. [] = none is cleared. */
  clearLayers: z.array(Layer),
  keep: z.array(Handle),
  /** Taken out wherever they are. */
  remove: z.array(Handle),
  /** Stay, transparent. */
  faint: z.array(Handle),
  /** Spare texts: their count `was` becomes `now` («SP5(7/3.5)»), the rest of the text stays. */
  counts: z.array(z.object({ handle: Handle, was: z.number().int(), now: z.number().int() })),
  lines: z.array(ExportLineSchema),
  symbols: z.array(ExportSymbolSchema),
  marks: z.array(ExportMarkSchema),
  texts: z.array(ExportTextSchema),
  stats: z.object({
    designFeatures: z.number().int().min(0),
    editedFeatures: z.number().int().min(0),
    addedFeatures: z.number().int().min(0),
  }),
});
export type DrawingExportModel = z.infer<typeof DrawingExportModelSchema>;
