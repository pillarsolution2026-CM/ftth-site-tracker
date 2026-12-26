import {
  ELEMENT_KEYS,
  lineNeedsDimensions,
  OdfPortsSchema,
  PlacementSchema,
  type CatalogItem,
  type ElementGroups,
  type ExecutionUpdate,
  type LineDimensions,
  type LineReviewStatus,
  type LinePerformer,
  type OfferedMaterial,
  type OfflineFeature,
  type OfflineFeatureGeometry,
  type UpdateFlag,
} from '@ftth/shared';
import { sql, type SQL } from 'drizzle-orm';
import { toDecimalText, toDecimalTextOrNull } from '../../../common/decimal-text.js';
import {
  installedMaterials,
  LINE_MATERIALS_JSON,
  projectMaterials,
  type MaterialJson,
} from '../../materials/infrastructure/line-materials-sql.js';
import { linePartOf } from '../../asbuilt/infrastructure/drizzle-drawing-state.queries.js';
import { DrizzleContractItemGroups } from '../../work-orders/infrastructure/drizzle-contract-item-groups.js';
import type { DbHandle } from '../../../db/db.module.js';
import { ELEMENT_CABINET } from '../../../db/element-cabinet.js';
import { ROUTE_FROM_CODE, ROUTE_TO_CODE, withRouteEnds } from '../../../db/route-ends.js';
import { clientCounts, countedLines } from '../../../db/split-lines.js';
import type {
  DrawingBackgroundSource,
  ExecutionReadQueries,
  ExecutionScope,
  LatestRevision,
  PublishedDrawing,
} from '../application/ports.js';
import {
  latestPublished,
  rowsOf,
  siteCondition,
  uuidArray,
} from './drizzle-execution.repository.js';

const iso = (value: Date | string): string => new Date(value).toISOString();

/**
 * An update is in a site scope through its element (ADR-054) or, for a planning update recorded on
 * a drawing instead of an element (ADR-056, `feature_id` NULL), through the site of its drawing.
 * Never an inner join on the feature: planning updates have none.
 */
function updateInScope(projectId: string, scope: ExecutionScope): SQL {
  if (scope.kind === 'project') return sql`true`;
  if (scope.siteIds.length === 0) return sql`false`;
  return sql`(
    (u.feature_id IS NOT NULL AND ${siteCondition(projectId, sql`u.design_revision_id`, sql`u.feature_id`, scope)})
    OR (u.drawing_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM site_drawings pd
      WHERE pd.project_id = u.project_id AND pd.id = u.drawing_id
        AND pd.site_id = ANY(${uuidArray(scope.siteIds)}))))`;
}

/** Read side of the sync endpoints. Every query is bound to `project_id` and the caller's scope. */
export class DrizzleExecutionReadQueries implements ExecutionReadQueries {
  constructor(private readonly db: DbHandle) {}

  async projectInfo(
    projectId: string,
  ): Promise<{ id: string; name: string; crsEpsg: number } | null> {
    const [row] = await rowsOf<{ id: string; name: string; crs_epsg: number }>(
      this.db,
      sql`SELECT id, name, crs_epsg FROM projects WHERE id = ${projectId}`,
    );
    return row ? { id: row.id, name: row.name, crsEpsg: row.crs_epsg } : null;
  }

  latestPublishedRevision(projectId: string, drawingId?: string): Promise<LatestRevision | null> {
    return latestPublished(this.db, projectId, { drawingId });
  }

  async publishedDrawings(projectId: string, scope: ExecutionScope): Promise<PublishedDrawing[]> {
    // ADR-054: a site scope sees only the drawings of its sites (NULL site never matches ANY).
    if (scope.kind === 'sites' && scope.siteIds.length === 0) return [];
    const inScope =
      scope.kind === 'project' ? sql`true` : sql`d.site_id = ANY(${uuidArray(scope.siteIds)})`;
    // Sites are read through the drawing; the site name is on the work-order side (read-only join).
    const rows = await rowsOf<{
      drawing_id: string;
      site_id: string | null;
      site_name: string | null;
      kind: PublishedDrawing['kind'];
      ordinal: number;
      id: string;
      rev_no: number;
      published_at: Date;
      tiles_storage_key: string | null;
    }>(
      this.db,
      sql`SELECT DISTINCT ON (d.id) d.id AS drawing_id, d.site_id, s.name AS site_name,
                 d.drawing_kind AS kind, d.ordinal, r.id, r.rev_no, r.published_at,
                 r.tiles_storage_key
          FROM site_drawings d
          JOIN design_revisions r ON r.project_id = d.project_id AND r.drawing_id = d.id
          LEFT JOIN work_order_sites s ON s.project_id = d.project_id AND s.id = d.site_id
          WHERE d.project_id = ${projectId} AND r.status = 'published' AND ${inScope}
          ORDER BY d.id, r.rev_no DESC`,
    );
    return rows
      .map((row) => ({
        drawingId: row.drawing_id,
        siteId: row.site_id,
        siteName: row.site_name,
        kind: row.kind,
        ordinal: row.ordinal,
        revision: {
          id: row.id,
          drawingId: row.drawing_id,
          revNo: row.rev_no,
          publishedAt: new Date(row.published_at),
          hasTiles: row.tiles_storage_key !== null,
        },
      }))
      .sort(
        (a, b) =>
          (a.siteName ?? '￿').localeCompare(b.siteName ?? '￿') ||
          (a.kind === b.kind ? a.ordinal - b.ordinal : a.kind === 'general' ? -1 : 1),
      );
  }

  async drawingBackground(
    projectId: string,
    revisionId: string,
  ): Promise<DrawingBackgroundSource | null> {
    const [row] = await rowsOf<{
      cad_file_id: string;
      crs_epsg: number;
      metres_per_unit: string;
      placement: unknown;
      view_status: DrawingBackgroundSource['viewStatus'];
      view_storage_key: string | null;
      view_size_bytes: number | null;
    }>(
      this.db,
      sql`SELECT r.cad_file_id, r.crs_epsg, r.metres_per_unit, r.placement,
                 f.view_status, f.view_storage_key, f.view_size_bytes
          FROM design_revisions r
          JOIN cad_files f ON f.project_id = r.project_id AND f.id = r.cad_file_id
          WHERE r.project_id = ${projectId} AND r.id = ${revisionId}`,
    );
    if (!row) return null;
    const placement = row.placement === null ? null : PlacementSchema.safeParse(row.placement);
    return {
      cadFileId: row.cad_file_id,
      crsEpsg: row.crs_epsg,
      metresPerUnit: toDecimalText(row.metres_per_unit),
      placement: placement?.success ? placement.data : null,
      viewStatus: row.view_status,
      viewStorageKey: row.view_storage_key,
      viewSizeBytes: row.view_size_bytes,
    };
  }

  async featuresInScope(
    projectId: string,
    revisionId: string,
    scope: ExecutionScope,
    as: 'design' | 'standing',
  ): Promise<OfflineFeature[]> {
    const source = as === 'design' ? sql`design_features` : sql`revision_elements`;
    // Coordinates leave the database in the revision CRS (metres), 3 decimals = millimetres.
    const rows = await rowsOf<{
      feature_id: string;
      feature_type: OfflineFeature['type'];
      code: string | null;
      layer: string;
      geojson: string;
      length_m: string | null;
      has_cabinet: boolean;
      source_handle: string;
      route_from: string | null;
      route_to: string | null;
    }>(
      this.db,
      sql`SELECT df.feature_id, df.feature_type, df.code, df.layer, df.source_handle,
                 ST_AsGeoJSON(df.geom, 3) AS geojson, df.length_m::text AS length_m,
                 ${ELEMENT_CABINET} IS NOT NULL AS has_cabinet,
                 ${ROUTE_FROM_CODE} AS route_from, ${ROUTE_TO_CODE} AS route_to
          FROM ${source} df
          JOIN design_revisions r ON r.project_id = df.project_id AND r.id = df.revision_id
          JOIN site_drawings d ON d.project_id = r.project_id AND d.id = r.drawing_id
          WHERE df.project_id = ${projectId} AND df.revision_id = ${revisionId}
            AND ${siteCondition(projectId, sql`df.revision_id`, sql`df.feature_id`, scope)}
          ORDER BY df.feature_type, df.code NULLS LAST, df.feature_id`,
    );
    return rows.map((row) => {
      const parsed = JSON.parse(row.geojson) as OfflineFeatureGeometry;
      const geometry: OfflineFeatureGeometry =
        parsed.type === 'Point'
          ? { type: 'Point', coordinates: [parsed.coordinates[0], parsed.coordinates[1]] }
          : { type: 'LineString', coordinates: parsed.coordinates.map(([x, y]) => [x, y]) };
      return {
        id: row.feature_id,
        type: row.feature_type,
        code: row.code,
        layer: row.layer,
        geometry,
        lengthM: toDecimalTextOrNull(row.length_m),
        hasCabinet: row.has_cabinet,
        sourceHandle: row.source_handle,
        ...withRouteEnds(row),
      };
    });
  }

  async revisionView(
    projectId: string,
    revisionId: string,
  ): Promise<{ storageKey: string; sizeBytes: number } | null> {
    const [row] = await rowsOf<{ view_storage_key: string | null; view_size_bytes: number | null }>(
      this.db,
      sql`SELECT f.view_storage_key, f.view_size_bytes
          FROM design_revisions r
          JOIN cad_files f ON f.project_id = r.project_id AND f.id = r.cad_file_id
          WHERE r.project_id = ${projectId} AND r.id = ${revisionId} AND r.status = 'published'
            AND f.view_status = 'ready'`,
    );
    return row?.view_storage_key && row.view_size_bytes !== null
      ? { storageKey: row.view_storage_key, sizeBytes: row.view_size_bytes }
      : null;
  }

  async catalog(projectId: string, scope: ExecutionScope): Promise<CatalogItem[]> {
    // ADR-054 (security review M1): a supervisor sees only the lines of the work orders his sites
    // belong to; contractor lines follow their items.
    if (scope.kind === 'sites' && scope.siteIds.length === 0) return [];
    const inScope =
      scope.kind === 'project'
        ? sql`true`
        : sql`i.work_order_id IN (SELECT s.work_order_id FROM work_order_sites s
                                WHERE s.project_id = ${projectId} AND s.id = ANY(${uuidArray(scope.siteIds)}))`;
    const rows = await rowsOf<{
      id: string;
      work_order_id: string;
      number: string;
      line_no: number;
      code: string;
      description: string;
      unit: string;
      quantity: string;
      work_type: CatalogItem['workType'];
      recorded: string;
      contract_item_id: string | null;
    }>(
      this.db,
      // ADR-083: «المسجّل» of a line split by scope counts per element the least of its parts.
      sql`SELECT i.id, i.work_order_id, o.number, i.line_no, i.code, i.description, i.unit,
                 i.quantity::text AS quantity, i.work_type, i.contract_item_id,
                 COALESCE(c.executed, 0)::text AS recorded
          FROM work_order_items i
          JOIN work_orders o ON o.project_id = i.project_id AND o.id = i.work_order_id
          LEFT JOIN (${clientCounts(projectId, countedLines(sql`s.project_id = ${projectId}`))}) c
            ON c.work_order_item_id = i.id
          WHERE i.project_id = ${projectId} AND ${inScope}
          ORDER BY o.number, i.line_no`,
    );
    // Contractor lines (ADR-052): quantities only, never prices.
    const contractorRows = await rowsOf<{
      id: string;
      work_order_item_id: string;
      contractor_id: string;
      contractor_name: string;
      scope: string | null;
      quantity: string;
      recorded: string;
      registered_on: string;
    }>(
      this.db,
      sql`SELECT cl.id, cl.work_order_item_id, c.id AS contractor_id, c.name AS contractor_name,
                 cl.scope, cl.quantity::text AS quantity,
                 to_char(r.registered_on, 'YYYY-MM-DD') AS registered_on,
                 COALESCE((
                   SELECT sum(l.quantity) FROM execution_line_state l
                   WHERE l.contractor_line_id = cl.id AND l.status <> 'rejected'), 0)::text AS recorded
          FROM contractor_lines cl
          JOIN contractor_registrations r ON r.project_id = cl.project_id AND r.id = cl.registration_id
          JOIN contractors c ON c.id = r.contractor_id
          WHERE cl.project_id = ${projectId}
          ORDER BY c.name COLLATE "C", cl.scope COLLATE "C" NULLS FIRST, cl.id`,
    );
    const contractorsOf = new Map<string, CatalogItem['contractors']>();
    for (const row of contractorRows) {
      const list = contractorsOf.get(row.work_order_item_id) ?? [];
      list.push({
        contractorLineId: row.id,
        contractorId: row.contractor_id,
        contractorName: row.contractor_name,
        scope: row.scope,
        quantity: toDecimalText(row.quantity),
        recordedQuantity: toDecimalText(row.recorded),
        registeredOn: row.registered_on,
      });
      contractorsOf.set(row.work_order_item_id, list);
    }
    // ADR-056: the effective ADR-048 group of each line (rule or admin choice) and whether the
    // supervisor types length x width x depth on it.
    const groups = await new DrizzleContractItemGroups(this.db).groupsOf(
      rows.flatMap((row) => (row.contract_item_id === null ? [] : [row.contract_item_id])),
    );
    return rows.map((row) => {
      const group =
        row.contract_item_id === null ? null : (groups.get(row.contract_item_id) ?? null);
      return {
        id: row.id,
        workOrderId: row.work_order_id,
        workOrderNumber: row.number,
        lineNo: row.line_no,
        code: row.code,
        description: row.description,
        unit: row.unit,
        quantity: toDecimalText(row.quantity),
        workType: row.work_type,
        recordedQuantity: toDecimalText(row.recorded),
        contractors: contractorsOf.get(row.id) ?? [],
        group,
        needsDimensions: lineNeedsDimensions(row.unit, group),
      };
    });
  }

  async elementGroups(): Promise<ElementGroups[]> {
    const rows = await rowsOf<{ element: ElementGroups['element']; mains: string[] }>(
      this.db,
      sql`SELECT element, mains FROM element_group_map`,
    );
    // Stable order: the order of ELEMENT_KEYS, not of the table.
    return rows
      .map((row) => ({ element: row.element, mains: row.mains }))
      .sort((a, b) => ELEMENT_KEYS.indexOf(a.element) - ELEMENT_KEYS.indexOf(b.element));
  }

  async materials(projectId: string): Promise<OfferedMaterial[]> {
    const list = await projectMaterials(this.db, projectId);
    return list
      .filter(({ state }) => state.kind !== null)
      .map(({ name, unit, state }) => ({ name, unit, state }));
  }

  async changes(
    projectId: string,
    scope: ExecutionScope,
    cursor: string,
    limit: number,
  ): Promise<{ updates: ExecutionUpdate[]; seqs: string[] }> {
    const rows = await rowsOf<{
      id: string;
      client_op_id: string;
      feature_id: string | null;
      feature_type: ExecutionUpdate['featureType'];
      drawing_id: string | null;
      design_revision_id: string;
      user_id: string;
      device_id: string;
      work_type: ExecutionUpdate['workType'];
      status: ExecutionUpdate['status'];
      label: string | null;
      note: string | null;
      captured_at: Date;
      work_date: string;
      received_at: Date;
      gps_distance_m: string | null;
      flags: UpdateFlag[];
      review_reason: string | null;
      sync_seq: string;
      lines: {
        workOrderItemId: string;
        quantity: string;
        role: 'work' | 'material';
        performer: LinePerformer | null;
        dimensions: LineDimensions | null;
        part: unknown;
        review: {
          lineNo: number;
          status: LineReviewStatus;
          quantity: string;
          decisionCount: number;
          correctionCount: number;
          reason: string | null;
          materials: MaterialJson[];
          odfPorts: unknown;
          part: unknown;
        };
      }[];
      photos: { photoId: string; requirementKey: string; sizeBytes: number; stored: boolean }[];
    }>(
      this.db,
      sql`SELECT u.id, u.client_op_id, u.feature_id, u.feature_type, u.drawing_id, u.design_revision_id,
                 u.user_id, u.device_id, u.work_type, u.status, u.label, u.note, u.captured_at,
                 to_char(u.work_date, 'YYYY-MM-DD') AS work_date, u.received_at, u.gps_distance_m::text AS gps_distance_m, u.flags,
                 u.review_reason, u.sync_seq::text AS sync_seq,
                 (SELECT COALESCE(json_agg(json_build_object(
                     'workOrderItemId', l.work_order_item_id,
                     'quantity', l.quantity::text,
                     'role', l.role,
                     'performer', CASE
                       WHEN l.performer = 'contractor' THEN json_build_object(
                         'kind', 'contractor', 'contractorLineId', l.contractor_line_id)
                       -- ADR-083: the own crew's part of a split line, absent elsewhere.
                       WHEN l.performer = 'self' AND l.own_scope IS NOT NULL
                         THEN json_build_object('kind', 'self', 'scope', l.own_scope)
                       WHEN l.performer = 'self' THEN json_build_object('kind', 'self')
                     END,
                     'dimensions', CASE WHEN l.length_m IS NULL THEN NULL ELSE json_build_object(
                       'lengthM', l.length_m::text, 'widthM', l.width_m::text,
                       'depthM', l.depth_m::text) END,
                     -- ADR-071: the line's review and materials in force, for the phone.
                     'review', json_build_object(
                       'lineNo', l.line_no,
                       'status', ls.status,
                       'quantity', ls.quantity::text,
                       'decisionCount', ls.decision_count,
                       'correctionCount', ls.correction_count,
                       'reason', (SELECT x.reason FROM execution_line_decisions x
                                  WHERE x.update_id = ls.update_id AND x.line_no = ls.line_no
                                    AND ls.status IN ('rejected', 'returned')
                                  ORDER BY x.decision_no DESC LIMIT 1),
                       'materials', ${LINE_MATERIALS_JSON},
                       -- ADR-085: the box's ODF ports in force.
                       'odfPorts', ls.odf_ports,
                       'part', ls.part),
                     -- ADR-097: where on the route, as recorded.
                     'part', l.part) ORDER BY l.line_no), '[]')
                  FROM execution_update_lines l
                  JOIN execution_line_state ls
                    ON ls.update_id = l.update_id AND ls.line_no = l.line_no
                  WHERE l.update_id = u.id) AS lines,
                 (SELECT COALESCE(json_agg(json_build_object(
                     'photoId', p.id,
                     'requirementKey', p.requirement_key,
                     'sizeBytes', p.size_bytes,
                     'stored', p.stored_at IS NOT NULL) ORDER BY p.taken_at, p.id), '[]')
                  FROM execution_photos p WHERE p.update_id = u.id) AS photos
          FROM execution_updates u
          WHERE u.project_id = ${projectId} AND u.sync_seq > ${cursor}::bigint
            AND ${updateInScope(projectId, scope)}
          ORDER BY u.sync_seq
          LIMIT ${limit}`,
    );
    return {
      seqs: rows.map((row) => row.sync_seq),
      updates: rows.map((row) => ({
        id: row.id,
        clientOpId: row.client_op_id,
        featureId: row.feature_id,
        featureType: row.feature_type,
        drawingId: row.drawing_id,
        designRevisionId: row.design_revision_id,
        userId: row.user_id,
        deviceId: row.device_id,
        workType: row.work_type,
        status: row.status,
        lines: row.lines.map(({ review, ...line }) => ({
          ...line,
          part: linePartOf(line.part),
          review: {
            ...review,
            quantity: toDecimalText(review.quantity),
            odfPorts: OdfPortsSchema.catch([]).parse(review.odfPorts ?? []),
            part: linePartOf(review.part),
            materials: installedMaterials(review.materials).map(
              ({ id, name, unit, kind, main, quantity, details }) => ({
                id,
                name,
                unit,
                kind,
                main,
                quantity,
                details,
              }),
            ),
          },
          quantity: toDecimalText(line.quantity),
          dimensions: line.dimensions
            ? {
                lengthM: toDecimalText(line.dimensions.lengthM),
                widthM: toDecimalText(line.dimensions.widthM),
                depthM: toDecimalText(line.dimensions.depthM),
              }
            : null,
        })),
        label: row.label,
        note: row.note,
        capturedAt: iso(row.captured_at),
        workDate: row.work_date,
        receivedAt: iso(row.received_at),
        gpsDistanceM: toDecimalTextOrNull(row.gps_distance_m),
        flags: row.flags,
        reviewReason: row.review_reason,
        photos: row.photos,
      })),
    };
  }
}
