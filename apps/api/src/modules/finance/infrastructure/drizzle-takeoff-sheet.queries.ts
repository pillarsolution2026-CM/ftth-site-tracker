import { sql } from 'drizzle-orm';
import { toDecimalText } from '../../../common/decimal-text.js';
import type { Database } from '../../../db/db.module.js';
import { cabinetKey, ELEMENT_CABINET } from '../../../db/element-cabinet.js';
import { rowsOf, uuidArray } from '../../../db/sql.js';
import type {
  SheetHeaderFacts,
  SheetSourceRow,
  TakeoffSheetQueries,
} from '../application/takeoff-sheets.ports.js';
import { pointName, type DrawingNetwork } from '../domain/takeoff-sheets.js';

/** A symbol at a route end counts within 1 m (ROUTE_NODE_ITEM_M of the CAD checks). */
const END_ELEMENT_M = 1.0;

export class DrizzleTakeoffSheetQueries implements TakeoffSheetQueries {
  constructor(private readonly db: Database) {}

  async sources(
    projectId: string,
    certificateId: string,
    version: number,
  ): Promise<SheetSourceRow[]> {
    const rows = await rowsOf<{
      work_order_item_id: string;
      quantity: string;
      site_id: string;
      drawing_id: string;
      drawing_kind: 'general' | 'secondary';
      feature_id: string | null;
      feature_type: string | null;
      cabinet_key: string | null;
      length_m: string | null;
      width_m: string | null;
      depth_m: string | null;
      revision_id: string;
      rev_no: number;
    }>(
      this.db,
      sql`SELECT s.work_order_item_id, s.quantity::text, d.site_id, d.id AS drawing_id,
                 d.drawing_kind, u.feature_id, df.feature_type,
                 ${ELEMENT_CABINET} AS cabinet_key,
                 l.length_m::text, l.width_m::text, l.depth_m::text,
                 r.id AS revision_id, r.rev_no
          FROM client_certificate_sources s
          JOIN execution_updates u ON u.project_id = s.project_id AND u.id = s.update_id
          JOIN execution_update_lines l ON l.update_id = s.update_id AND l.line_no = s.line_no
          JOIN design_revisions r ON r.project_id = u.project_id AND r.id = u.design_revision_id
          JOIN site_drawings d
            ON d.project_id = u.project_id AND d.id = COALESCE(u.drawing_id, r.drawing_id)
          LEFT JOIN design_features df
            ON df.revision_id = u.design_revision_id AND df.feature_id = u.feature_id
          WHERE s.project_id = ${projectId} AND s.certificate_id = ${certificateId}
            AND s.version = ${version}
          ORDER BY u.work_date, u.received_at, u.id, s.line_no`,
    );
    return rows.map((row) => ({
      workOrderItemId: row.work_order_item_id,
      quantity: toDecimalText(row.quantity),
      siteId: row.site_id,
      drawingId: row.drawing_id,
      drawingKind: row.drawing_kind,
      featureId: row.feature_id,
      featureType: row.feature_type,
      cabinetKey: row.cabinet_key,
      dimensions:
        row.length_m !== null && row.width_m !== null && row.depth_m !== null
          ? {
              lengthM: toDecimalText(row.length_m),
              widthM: toDecimalText(row.width_m),
              depthM: toDecimalText(row.depth_m),
            }
          : null,
      revisionId: row.revision_id,
      revNo: row.rev_no,
    }));
  }

  async networks(
    projectId: string,
    revisions: readonly { drawingId: string; revisionId: string }[],
  ): Promise<DrawingNetwork[]> {
    if (revisions.length === 0) return [];
    const ids = revisions.map((r) => r.revisionId);
    const points = await rowsOf<{
      revision_id: string;
      feature_id: string;
      feature_type: string;
      code: string | null;
      reading_number: string | null;
      reading_name: string | null;
      reading_type: string | null;
      cabinet_key: string | null;
      on_route: string | null;
    }>(
      this.db,
      sql`SELECT p.revision_id, p.feature_id, p.feature_type, p.code,
                 p.attrs -> 'reading' ->> 'number' AS reading_number,
                 p.attrs -> 'reading' ->> 'name' AS reading_name,
                 p.attrs -> 'reading' ->> 'type' AS reading_type,
                 CASE WHEN p.feature_type = 'cabinet'
                      THEN ${cabinetKey(sql`COALESCE(p.code, p.attrs -> 'reading' ->> 'name')`)} END
                   AS cabinet_key,
                 ring.feature_id AS on_route
          FROM design_features p
          LEFT JOIN LATERAL (
            SELECT rt.feature_id FROM design_features rt
            WHERE p.feature_type = 'ring' AND rt.revision_id = p.revision_id
              AND rt.feature_type = 'route' AND ST_DWithin(rt.geom, p.geom, ${END_ELEMENT_M})
            ORDER BY rt.geom <-> p.geom, rt.feature_id LIMIT 1) ring ON true
          WHERE p.project_id = ${projectId} AND p.revision_id = ANY(${uuidArray(ids)})
            AND p.feature_type <> 'route'`,
    );
    // Each end: the nearest end element within 1 m, else a bare node at the end (0.05 m grid,
    // the CAD «route ends touch» distance).
    const bare = (point: ReturnType<typeof sql>) =>
      sql`'xy:' || round(ST_X(${point})::numeric / 0.05) || ':' || round(ST_Y(${point})::numeric / 0.05)`;
    const endElement = (point: ReturnType<typeof sql>) =>
      sql`(SELECT p.feature_id::text FROM design_features p
           WHERE p.revision_id = rt.revision_id
             AND p.feature_type IN ('cabinet', 'box', 'joint', 'hhi', 'mh')
             AND ST_DWithin(p.geom, ${point}, ${END_ELEMENT_M})
           ORDER BY p.geom <-> ${point}, p.feature_id LIMIT 1)`;
    const start = sql`ST_StartPoint(rt.geom)`;
    const end = sql`ST_EndPoint(rt.geom)`;
    const routes = await rowsOf<{
      revision_id: string;
      feature_id: string;
      start_node: string;
      end_node: string;
    }>(
      this.db,
      sql`SELECT rt.revision_id, rt.feature_id,
                 COALESCE(${endElement(start)}, ${bare(start)}) AS start_node,
                 COALESCE(${endElement(end)}, ${bare(end)}) AS end_node
          FROM design_features rt
          WHERE rt.project_id = ${projectId} AND rt.revision_id = ANY(${uuidArray(ids)})
            AND rt.feature_type = 'route'
          ORDER BY rt.feature_id`,
    );
    return revisions.map(({ drawingId, revisionId }) => ({
      drawingId,
      points: points
        .filter((p) => p.revision_id === revisionId)
        .map((p) => ({
          featureId: p.feature_id,
          featureType: p.feature_type,
          name: pointName({
            featureType: p.feature_type,
            code: p.code,
            readingNumber: p.reading_number,
            readingName: p.reading_name,
            readingType: p.reading_type,
          }),
          cabinetKey: p.cabinet_key,
          onRoute: p.on_route,
        })),
      routes: routes
        .filter((r) => r.revision_id === revisionId)
        .map((r) => ({ featureId: r.feature_id, start: r.start_node, end: r.end_node })),
    }));
  }

  async header(projectId: string): Promise<SheetHeaderFacts | null> {
    const [order] = await rowsOf<{
      id: string;
      number: string;
      contract_number: string;
      contract_name: string;
      central: string | null;
      governorate: string | null;
    }>(
      this.db,
      sql`SELECT o.id, o.number, o.central, o.governorate, c.number AS contract_number,
                 c.name AS contract_name
          FROM work_orders o
          JOIN projects p ON p.id = o.project_id
          JOIN contracts c ON c.id = p.contract_id
          WHERE o.project_id = ${projectId}`,
    );
    if (!order) return null;
    const sites = await rowsOf<{ id: string; name: string }>(
      this.db,
      sql`SELECT id, name FROM work_order_sites
          WHERE project_id = ${projectId} AND work_order_id = ${order.id}
          ORDER BY position, id`,
    );
    return {
      contractNumber: order.contract_number,
      contractTitle: order.contract_name,
      workOrderNumber: order.number,
      central: order.central,
      governorate: order.governorate,
      sites,
    };
  }
}
