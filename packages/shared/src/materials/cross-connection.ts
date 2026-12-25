import { z } from 'zod';

/**
 * The cross-connection sheet of a cabinet (ADR-068 part 7-D): one row per box with its full path,
 * on the system's own template. Read live, at any time; a value that is not there is an empty cell
 * and a `missing` entry. Codes, the central side and GPON are always empty (filled outside).
 *
 * - Only lines accepted by QC give values (materials follow their line, ADR-066).
 * - Boxes and their numbers come from the latest published Secondary of the site.
 * - GPS = the update of the last accepted BOX (cabinet: كابينه) line.
 * - Feeder cable / bundle = recorded on the one General route that ends at the cabinet.
 * - ODF1 = the cabinet ODF whose cores are the feeder cable's; the other one is ODF2.
 * - ADR-085: a box's ODF ports are the ones the supervisor recorded (`odf-ports.ts`), never
 *   computed.
 */
export const ODF_CASSETTE_PORTS = 12;

export interface BoxLgxPorts {
  lgxNo: number;
  lgxPort: number;
  /** ODF1 cassette and port of the LGX input; the central port is `lgxNo`. */
  odf1Cassette: number;
  odf1Port: number;
}

/** LGX of a box, sequential by box number (owner 2026-11-28). */
export function boxLgxPorts(boxNumber: number, lgxOutputs: number): BoxLgxPorts {
  const lgxNo = Math.ceil(boxNumber / lgxOutputs);
  return {
    lgxNo,
    lgxPort: ((boxNumber - 1) % lgxOutputs) + 1,
    odf1Cassette: Math.ceil(lgxNo / ODF_CASSETTE_PORTS),
    odf1Port: ((lgxNo - 1) % ODF_CASSETTE_PORTS) + 1,
  };
}

export const CROSS_CONNECTION_FIELDS = [
  'cabinet_gps',
  'feeder_cable',
  'feeder_bundle',
  'odf1',
  'odf2',
  'lgx',
  'box_number',
  'box',
  'box_gps',
  'box_cable',
  'box_bundle',
  'box_ports',
] as const;
export const CrossConnectionFieldSchema = z.enum(CROSS_CONNECTION_FIELDS);
export type CrossConnectionField = z.infer<typeof CrossConnectionFieldSchema>;

/**
 * - not_recorded / pending_review / returned / rejected: of the latest line that would give it.
 * - no_gps: accepted, recorded without a GPS fix.
 * - unclear: several different values are recorded (or ODF1 and ODF2 cannot be told apart).
 * - no_box_material (ADR-088): the box's installation (`installsBox`) is approved without a box
 *   material, so the box's type and capacity are not known.
 * - needs_feeder (ADR-087): ODF1 and ODF2 are told apart by the feeder cable's cores, which are
 *   not known yet (no feeder route, or its cable not recorded or unclear).
 * - no_route / several_routes: the General route that ends at the cabinet.
 * - bad_number / duplicate_number: the box number in the drawing.
 * - mixed: LGX of different outputs (lgx).
 * - short: the LGX outputs recorded are fewer than the boxes.
 * - clash (ADR-085): another box of the cabinet holds one of the box's recorded ports.
 * - over_capacity (ADR-085): a recorded ODF2 cassette is beyond the recorded ODF2's capacity
 *   (12 ports a cassette); the ports are still written.
 * - no_tube_colour / no_bundle_number / bundle_not_recorded: the bundle of a box.
 */
export const CROSS_CONNECTION_REASONS = [
  'not_recorded',
  'pending_review',
  'returned',
  'rejected',
  'no_gps',
  'unclear',
  'needs_feeder',
  'no_box_material',
  'no_route',
  'several_routes',
  'bad_number',
  'duplicate_number',
  'mixed',
  'short',
  'clash',
  'over_capacity',
  'no_tube_colour',
  'no_bundle_number',
  'bundle_not_recorded',
] as const;
export const CrossConnectionReasonSchema = z.enum(CROSS_CONNECTION_REASONS);
export type CrossConnectionReason = z.infer<typeof CrossConnectionReasonSchema>;

export const CrossConnectionMissingSchema = z.object({
  /** Null = the cabinet itself; else the box as drawn («Box 9»). */
  boxName: z.string().nullable(),
  field: CrossConnectionFieldSchema,
  reason: CrossConnectionReasonSchema,
  /** returned / rejected: the reason the reviewer wrote. */
  comment: z.string().nullable(),
  /** Work date of the line the reason is about (YYYY-MM-DD). */
  workDate: z.string().nullable(),
});
export type CrossConnectionMissing = z.infer<typeof CrossConnectionMissingSchema>;

/**
 * GET /projects/:projectId/cross-connection (`execution:read`; a supervisor: his sites only):
 * every cabinet of the published Secondary drawings.
 */
export const CrossConnectionListResponseSchema = z.object({
  cabinets: z.array(
    z.object({
      siteId: z.uuid(),
      siteName: z.string(),
      /** cabinetNameKey, the `cabinet` query of the file. */
      cabinetKey: z.string(),
      cabinetName: z.string(),
      boxCount: z.number().int().min(0),
      missing: z.array(CrossConnectionMissingSchema),
    }),
  ),
});
export type CrossConnectionListResponse = z.infer<typeof CrossConnectionListResponseSchema>;

/**
 * GET /projects/:projectId/cross-connection/:siteId/sheet.xlsx?cabinet=KEY (`execution:read`,
 * same scope). 404 NOT_FOUND: no such cabinet, or a site out of the scope of the caller.
 */
export const CrossConnectionFileQuerySchema = z.object({
  cabinet: z.string().min(1).max(200),
});
export type CrossConnectionFileQuery = z.infer<typeof CrossConnectionFileQuerySchema>;

/** Plain ASCII download name. */
export const crossConnectionFileName = (cabinetKey: string): string =>
  `cross-connection-${cabinetKey.replace(/[^A-Za-z0-9-]+/g, '_')}.xlsx`;
