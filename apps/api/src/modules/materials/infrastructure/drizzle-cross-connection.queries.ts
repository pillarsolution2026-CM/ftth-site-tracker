import {
  installsBox,
  MaterialKindSchema,
  MaterialSpecsSchema,
  OdfPortsSchema,
  recordsOdfPorts,
} from '@ftth/shared';
import { sql, type SQL } from 'drizzle-orm';
import { toDecimalText, toDecimalTextOrNull } from '../../../common/decimal-text.js';
import { contractItemMains } from '../../../db/contract-main-groups.js';
import type { DbHandle } from '../../../db/db.module.js';
import { cabinetKey, ELEMENT_CABINET } from '../../../db/element-cabinet.js';
import { FROM_UPDATES, inScope, JOIN_ELEMENT } from '../../../db/recorded-updates.js';
import { nearestEndElement } from '../../../db/route-ends.js';
import { revisionElements } from '../../../db/revision-elements.js';
import { rowsOf, uuidArray } from '../../../db/sql.js';
import type { ExecutionScope } from '../../execution/application/ports.js';
import { pointName } from '../../finance/domain/takeoff-sheets.js';
import { boxLabel } from '../domain/box-label.js';
import type { CrossConnectionQueries } from '../application/cross-connection.ports.js';
import type {
  BoxFact,
  CabinetFacts,
  LineFact,
  LineStatus,
  MaterialFact,
} from '../domain/cross-connection.js';
import { contractOf } from './line-materials-sql.js';

/** The latest published revision of each drawing of the scope's sites (not withdrawn). */
const latestRevisions = (projectId: string, where: SQL): SQL => sql`latest AS (
  SELECT DISTINCT ON (d.id) d.id AS drawing_id, d.site_id, d.drawing_kind, r.id AS revision_id
  FROM site_drawings d
  JOIN design_revisions r ON r.project_id = d.project_id AND r.drawing_id = d.id
  WHERE d.project_id = ${projectId} AND d.site_id IS NOT NULL AND d.withdrawn_at IS NULL
    AND r.status = 'published' AND ${where}
  ORDER BY d.id, r.published_at DESC, r.rev_no DESC)`;

interface DesignRow {
  site_id: string;
  site_name: string;
  feature_id: string;
  feature_type: string;
  code: string | null;
  code_key: string | null;
  reading_number: string | null;
  reading_name: string | null;
  reading_type: string | null;
  read_key: string | null;
}

interface LineRow {
  update_id: string;
  line_no: number;
  feature_id: string;
  feature_type: string | null;
  site_id: string;
  key: string | null;
  contract_item_id: string;
  status: LineStatus;
  work_date: string;
  received_at: string;
  decided_at: string | null;
  decision_reason: string | null;
  lat: number | null;
  lng: number | null;
  /** ADR-085: the performer's part and the ODF ports in force. */
  scope: string | null;
  odf_ports: unknown;
}

interface MaterialRow {
  update_id: string;
  line_no: number;
  kind: string;
  specs: unknown;
  quantity: string;
  drum_start: string | null;
  drum_end: string | null;
  bundle_no: number | null;
  tube_colour: string | null;
  address: string | null;
}

const iso = (value: string | null): string | null =>
  value === null ? null : new Date(value).toISOString();

interface Draft {
  siteId: string;
  siteName: string;
  key: string;
  name: string | null;
  boxes: BoxFact[];
}

/**
 * Facts of the cross-connection sheets (ADR-068), a fixed number of reads whatever the number of
 * cabinets: the design of the latest published drawings, the feeder routes, the work lines of the
 * elements involved and their approved materials.
 */
export class DrizzleCrossConnectionQueries implements CrossConnectionQueries {
  constructor(private readonly db: DbHandle) {}

  async workOrderNumber(projectId: string): Promise<string | null> {
    const [order] = await rowsOf<{ number: string }>(
      this.db,
      sql`SELECT number FROM work_orders WHERE project_id = ${projectId}`,
    );
    return order?.number ?? null;
  }

  async cabinetFacts(
    projectId: string,
    scope: ExecutionScope,
    only?: { siteId: string; cabinetKey: string },
  ): Promise<CabinetFacts[]> {
    const drafts = await this.design(projectId, scope, only);
    if (drafts.length === 0) return [];
    const siteIds = [...new Set(drafts.map((draft) => draft.siteId))];
    const routes = await this.feederRoutes(projectId, siteIds);
    const routeIds = [...new Set([...routes.values()].flat())];
    const boxIds = drafts.flatMap((draft) => draft.boxes.map((box) => box.featureId));
    const lines = await this.lines(projectId, siteIds, [...boxIds, ...routeIds]);

    const byFeature = new Map<string, LineFact[]>();
    const byCabinet = new Map<string, { all: LineFact[]; own: LineFact[] }>();
    const push = <K>(map: Map<K, LineFact[]>, key: K, fact: LineFact) =>
      map.set(key, [...(map.get(key) ?? []), fact]);
    for (const { row, fact } of lines) {
      push(byFeature, row.feature_id, fact);
      if (row.key === null) continue;
      const id = `${row.site_id}|${row.key}`;
      const entry = byCabinet.get(id) ?? { all: [], own: [] };
      entry.all.push(fact);
      if (row.feature_type === 'cabinet') entry.own.push(fact);
      byCabinet.set(id, entry);
    }
    return drafts.map((draft) => {
      const id = `${draft.siteId}|${draft.key}`;
      const own = byCabinet.get(id);
      return {
        siteId: draft.siteId,
        siteName: draft.siteName,
        cabinetKey: draft.key,
        cabinetName: draft.name ?? draft.key,
        boxes: draft.boxes.map((box) => ({ ...box, lines: byFeature.get(box.featureId) ?? [] })),
        cabinetLines: own?.own ?? [],
        elementLines: own?.all ?? [],
        routes: (routes.get(id) ?? []).map((featureId) => ({
          featureId,
          lines: byFeature.get(featureId) ?? [],
        })),
      };
    });
  }

  /** Cabinets and boxes of the latest published Secondary of each site drawing. */
  private async design(
    projectId: string,
    scope: ExecutionScope,
    only: { siteId: string; cabinetKey: string } | undefined,
  ): Promise<Draft[]> {
    const rows = await rowsOf<DesignRow>(
      this.db,
      sql`WITH ${latestRevisions(projectId, inScope(scope))}
          SELECT l.site_id, s.name AS site_name, df.feature_id::text, df.feature_type,
                 btrim(df.code) AS code, ${cabinetKey(sql`df.code`)} AS code_key,
                 df.attrs -> 'reading' ->> 'number' AS reading_number,
                 df.attrs -> 'reading' ->> 'name' AS reading_name,
                 df.attrs -> 'reading' ->> 'type' AS reading_type,
                 CASE WHEN df.feature_type = 'box' AND df.attrs -> 'reading' ->> 'of' = 'box'
                           AND jsonb_typeof(df.attrs -> 'reading' -> 'cabinet') = 'string'
                      THEN ${cabinetKey(sql`df.attrs -> 'reading' ->> 'cabinet'`)} END AS read_key
          FROM latest l
          JOIN work_order_sites s ON s.project_id = ${projectId} AND s.id = l.site_id
          JOIN ${revisionElements(sql`l.revision_id`)} df ON NOT df.cancelled AND NOT df.pending_add
          WHERE l.drawing_kind = 'secondary' AND df.feature_type IN ('cabinet', 'box')
          ORDER BY s.position, s.id, df.code, df.feature_id`,
    );
    const drafts = new Map<string, Draft>();
    const draftOf = (siteId: string, siteName: string, key: string): Draft => {
      const id = `${siteId}|${key}`;
      const found = drafts.get(id);
      if (found) return found;
      const created: Draft = { siteId, siteName, key, name: null, boxes: [] };
      drafts.set(id, created);
      return created;
    };
    for (const row of rows) {
      if (row.feature_type === 'cabinet') {
        if (row.code_key === null) continue;
        const draft = draftOf(row.site_id, row.site_name, row.code_key);
        draft.name ??= row.code;
      } else if (row.read_key !== null) {
        draftOf(row.site_id, row.site_name, row.read_key).boxes.push({
          featureId: row.feature_id,
          // ADR-086: «Box 1 (1-4/1)» in the missing list.
          name: boxLabel(
            pointName({
              featureType: 'box',
              code: row.code,
              readingNumber: row.reading_number,
              readingName: row.reading_name,
              readingType: row.reading_type,
            }),
            row.code,
          ),
          number: row.reading_number,
          lines: [],
        });
      }
    }
    const all = [...drafts.values()];
    return only === undefined
      ? all
      : all.filter((draft) => draft.siteId === only.siteId && draft.key === only.cabinetKey);
  }

  /**
   * The routes of the latest published General of each site that end at a cabinet: the nearest
   * end element within 1 m of what it draws (ADR-082), as the takeoff sheets read the network.
   * By `site|cabinet key`.
   */
  private async feederRoutes(
    projectId: string,
    siteIds: readonly string[],
  ): Promise<Map<string, string[]>> {
    const rows = await rowsOf<{ site_id: string; key: string; route_id: string }>(
      this.db,
      sql`WITH ${latestRevisions(projectId, sql`d.site_id = ANY(${uuidArray(siteIds)})`)}
          SELECT DISTINCT l.site_id, rt.feature_id::text AS route_id,
                 ${cabinetKey(sql`COALESCE(cab.code, cab.attrs -> 'reading' ->> 'name')`)} AS key
          FROM latest l
          JOIN ${revisionElements(sql`l.revision_id`)} rt ON rt.feature_type = 'route'
          CROSS JOIN LATERAL (
            SELECT ${nearestEndElement(sql`ST_StartPoint(rt.geom)`)} AS end_id
            UNION ALL
            SELECT ${nearestEndElement(sql`ST_EndPoint(rt.geom)`)}) e
          JOIN ${revisionElements(sql`rt.revision_id`, sql`e.end_id::uuid`)} cab
            ON cab.feature_type = 'cabinet'
          WHERE l.drawing_kind = 'general'
          ORDER BY l.site_id, key, route_id`,
    );
    const routes = new Map<string, string[]>();
    for (const row of rows) {
      const id = `${row.site_id}|${row.key}`;
      routes.set(id, [...(routes.get(id) ?? []), row.route_id]);
    }
    return routes;
  }

  /** Work lines of the given elements and of every element of a cabinet, with approved materials. */
  private async lines(
    projectId: string,
    siteIds: readonly string[],
    featureIds: readonly string[],
  ): Promise<{ row: LineRow; fact: LineFact }[]> {
    const contractId = await contractOf(this.db, projectId);
    const mains =
      contractId === null
        ? new Map<string, string>()
        : ((await contractItemMains(this.db, contractId)).get(contractId) ??
          new Map<string, string>());
    const rows = await rowsOf<LineRow>(
      this.db,
      sql`SELECT u.id AS update_id, ls.line_no, u.feature_id::text, df.feature_type, d.site_id,
                 ${ELEMENT_CABINET} AS key, i.contract_item_id::text, ls.status,
                 u.work_date::text, u.received_at, last.decided_at, last.reason AS decision_reason,
                 ST_Y(u.gps_wgs84) AS lat, ST_X(u.gps_wgs84) AS lng,
                 COALESCE(cl.scope, l.own_scope) AS scope, ls.odf_ports
          ${FROM_UPDATES}
          ${JOIN_ELEMENT}
          JOIN execution_line_state ls
            ON ls.project_id = u.project_id AND ls.update_id = u.id AND ls.role = 'work'
          JOIN execution_update_lines l ON l.update_id = ls.update_id AND l.line_no = ls.line_no
          LEFT JOIN contractor_lines cl
            ON cl.project_id = l.project_id AND cl.id = l.contractor_line_id
          JOIN work_order_items i ON i.project_id = ls.project_id AND i.id = ls.work_order_item_id
          LEFT JOIN LATERAL (
            SELECT x.decided_at, x.reason FROM execution_line_decisions x
            WHERE x.update_id = ls.update_id AND x.line_no = ls.line_no
            ORDER BY x.decision_no DESC LIMIT 1) last ON true
          WHERE u.project_id = ${projectId} AND u.feature_id IS NOT NULL
            AND (u.feature_id = ANY(${uuidArray(featureIds)})
                 OR (d.site_id = ANY(${uuidArray(siteIds)}) AND ${ELEMENT_CABINET} IS NOT NULL))
          ORDER BY u.work_date, u.received_at, u.id, ls.line_no`,
    );
    const approved = rows.filter((row) => row.status === 'approved');
    const materials = new Map<string, MaterialFact[]>();
    if (approved.length > 0) {
      const found = await rowsOf<MaterialRow>(
        this.db,
        sql`SELECT ms.update_id, ms.line_no, ms.kind, ms.specs, ms.quantity::text,
                   ms.drum_start::text, ms.drum_end::text, ms.bundle_no, ms.tube_colour, ms.address
            FROM update_material_state ms
            WHERE ms.project_id = ${projectId} AND NOT ms.removed AND ms.status = 'approved'
              AND ms.update_id = ANY(${uuidArray([...new Set(approved.map((row) => row.update_id))])})
            ORDER BY ms.seq`,
      );
      for (const row of found) {
        const kind = MaterialKindSchema.safeParse(row.kind);
        if (!kind.success) continue;
        const specs = MaterialSpecsSchema.safeParse(row.specs);
        const id = `${row.update_id}|${String(row.line_no)}`;
        materials.set(id, [
          ...(materials.get(id) ?? []),
          {
            kind: kind.data,
            specs: specs.success ? specs.data : {},
            quantity: toDecimalText(row.quantity),
            drumStart: toDecimalTextOrNull(row.drum_start),
            drumEnd: toDecimalTextOrNull(row.drum_end),
            bundleNo: row.bundle_no,
            tubeColour: row.tube_colour,
            address: row.address,
          },
        ]);
      }
    }
    return rows.map((row) => ({
      row,
      fact: {
        recordsPorts: recordsOdfPorts({
          featureType: row.feature_type,
          main: mains.get(row.contract_item_id) ?? null,
          scope: row.scope,
        }),
        installsBox: installsBox({
          featureType: row.feature_type,
          main: mains.get(row.contract_item_id) ?? null,
          scope: row.scope,
        }),
        odfPorts: OdfPortsSchema.catch([]).parse(row.odf_ports ?? []),
        main: mains.get(row.contract_item_id) ?? null,
        status: row.status,
        workDate: row.work_date,
        receivedAt: new Date(row.received_at).toISOString(),
        decidedAt: row.status === 'approved' ? iso(row.decided_at) : null,
        comment:
          row.status === 'returned' || row.status === 'rejected' ? row.decision_reason : null,
        gps: row.lat === null || row.lng === null ? null : { lat: row.lat, lng: row.lng },
        materials: materials.get(`${row.update_id}|${String(row.line_no)}`) ?? [],
      },
    }));
  }
}
