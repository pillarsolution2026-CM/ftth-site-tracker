import {
  cabinetNameKey,
  drawingLayersOf,
  LinePartSchema,
  type AsBuiltDrawingListResponse,
  type AsBuiltFeatureState,
  type DrawingElement,
  type DrawingStateSource,
  type FeatureType,
  type LineDimensions,
  type LinePart,
  type MappingRule,
  type RecordedWork,
} from '@ftth/shared';
import { sql, type SQL } from 'drizzle-orm';
import { toDecimalText, toDecimalTextOrNull } from '../../../common/decimal-text.js';
import type { DbHandle } from '../../../db/db.module.js';
import { revisionElements } from '../../../db/revision-elements.js';
import { rowsOf, uuidArray } from '../../../db/sql.js';
import {
  installedMaterials,
  LINE_MATERIALS_JSON,
  type MaterialJson,
} from '../../materials/infrastructure/line-materials-sql.js';
import { DrizzleContractItemGroups } from '../../work-orders/infrastructure/drizzle-contract-item-groups.js';
import type {
  AsBuiltScope,
  DrawingStateReader,
  DrawingToWrite,
  ExportTarget,
} from '../application/ports.js';
import { drawingElementOf } from '../domain/drawing-element.js';
import {
  EDIT_COLUMNS,
  iso,
  JOIN_ADD_EDIT,
  mapEdit,
  mapState,
  parseGeometry,
  STATE_DATA_COLUMNS,
  type EditRow,
  type StateRow,
} from './asbuilt-sql.js';

interface DrawingRow {
  drawing_id: string;
  site_id: string | null;
  site_name: string | null;
  kind: 'general' | 'secondary';
  ordinal: number;
  revision_id: string;
  rev_no: number;
  crs_epsg: number;
  cad_file_id: string;
  rules: MappingRule[];
}

interface ElementRow {
  feature_id: string;
  feature_type: FeatureType;
  origin: DrawingElement['origin'];
  pending_add: boolean;
  removed: boolean;
  code: string | null;
  layer: string;
  geojson: string;
  area: string | null;
  length_m: string | null;
  source_handle: string | null;
  text_handles: string[];
  attrs: Record<string, unknown>;
}

const inSites = (scope: AsBuiltScope): SQL =>
  scope.kind === 'project'
    ? sql`true`
    : scope.siteIds.length === 0
      ? sql`false`
      : sql`d.site_id = ANY(${uuidArray(scope.siteIds)})`;

/** The corners of a kept polygon, once each; null when nothing was kept. */
function cornersOf(geojson: string | null): DrawingElement['area'] {
  if (geojson === null) return null;
  const polygon = JSON.parse(geojson) as { coordinates?: [number, number][][] };
  const ring = polygon.coordinates?.[0] ?? [];
  return ring.length < 2 ? null : ring.slice(0, -1).map(([x, y]) => [x, y]);
}

/**
 * What the As-Built drawing of a published drawing is made of (ADR-097), always on its latest
 * published revision. Takes any database handle: the push and the review read it inside their own
 * transaction, so what they judge by is what they write on.
 */
export class DrizzleDrawingStateQueries implements DrawingStateReader {
  constructor(private readonly db: DbHandle) {}

  async drawings(projectId: string, scope: AsBuiltScope): Promise<AsBuiltDrawingListResponse> {
    const rows = await this.published(projectId, inSites(scope));
    return {
      items: rows.map((row) => ({
        drawingId: row.drawing_id,
        siteId: row.site_id,
        siteName: row.site_name,
        kind: row.kind,
        ordinal: row.ordinal,
        revisionId: row.revision_id,
        revNo: row.rev_no,
        cadFileId: row.cad_file_id,
      })),
    };
  }

  async source(
    projectId: string,
    drawingId: string,
    scope: AsBuiltScope,
    at: Date,
  ): Promise<DrawingStateSource | null> {
    const [row] = await this.published(projectId, sql`d.id = ${drawingId} AND ${inSites(scope)}`);
    return row ? this.load(projectId, row, at) : null;
  }

  async sourceOfRevision(
    projectId: string,
    revisionId: string,
    at: Date,
  ): Promise<DrawingStateSource | null> {
    const [row] = await this.published(
      projectId,
      sql`d.id = (SELECT x.drawing_id FROM design_revisions x
                  WHERE x.project_id = ${projectId} AND x.id = ${revisionId})`,
    );
    return row ? this.load(projectId, row, at) : null;
  }

  /** The published drawings of these sites (a client certificate judges by them). */
  async sourcesOfSites(
    projectId: string,
    siteIds: readonly string[],
    kinds: readonly DrawingRow['kind'][],
    at: Date,
  ): Promise<DrawingStateSource[]> {
    const rows = await this.published(projectId, inSites({ kind: 'sites', siteIds }));
    const out: DrawingStateSource[] = [];
    for (const row of rows) {
      if (kinds.includes(row.kind)) out.push(await this.load(projectId, row, at));
    }
    return out;
  }

  /** The drawing a file is asked of, with the frozen mapping it was read with. */
  async toWrite(
    projectId: string,
    { drawingId, siteId }: ExportTarget,
    at: Date,
  ): Promise<DrawingToWrite | null> {
    const where = drawingId
      ? sql`d.id = ${drawingId}`
      : sql`d.drawing_kind = 'general' AND ${siteId ? sql`d.site_id = ${siteId}` : sql`true`}`;
    const [row] = await this.published(projectId, where, sql`r.published_at DESC, r.rev_no DESC`);
    if (!row) return null;
    return { source: await this.load(projectId, row, at), mapping: row.rules };
  }

  /** The frozen mapping of a revision (which layers draw the network). */
  async mappingOf(projectId: string, revisionId: string): Promise<MappingRule[]> {
    const [row] = await rowsOf<{ rules: MappingRule[] }>(
      this.db,
      sql`SELECT rules FROM design_revisions
          WHERE project_id = ${projectId} AND id = ${revisionId}`,
    );
    return row?.rules ?? [];
  }

  /** The published drawings, each with its latest revision; by site, the General first. */
  private published(
    projectId: string,
    where: SQL,
    order = sql`s.name NULLS LAST, d.site_id, d.drawing_kind, d.ordinal`,
  ): Promise<DrawingRow[]> {
    return rowsOf<DrawingRow>(
      this.db,
      sql`SELECT d.id AS drawing_id, d.site_id, s.name AS site_name, d.drawing_kind AS kind,
                 d.ordinal, r.id AS revision_id, r.rev_no, r.crs_epsg, r.cad_file_id, r.rules
          FROM site_drawings d
          JOIN LATERAL (
            SELECT x.id, x.rev_no, x.crs_epsg, x.cad_file_id, x.rules, x.published_at
            FROM design_revisions x
            WHERE x.project_id = d.project_id AND x.drawing_id = d.id AND x.status = 'published'
            ORDER BY x.rev_no DESC LIMIT 1) r ON true
          LEFT JOIN work_order_sites s ON s.project_id = d.project_id AND s.id = d.site_id
          WHERE d.project_id = ${projectId} AND ${where}
          ORDER BY ${order}`,
    );
  }

  private async load(projectId: string, row: DrawingRow, at: Date): Promise<DrawingStateSource> {
    const stored = await this.elements(projectId, row);
    const elements = stored.map((element) =>
      drawingElementOf(
        {
          id: element.feature_id,
          type: element.feature_type,
          origin: element.origin,
          pendingAdd: element.pending_add,
          removed: element.removed,
          code: element.code,
          layer: element.layer,
          geometry: parseGeometry(element.geojson),
          area: cornersOf(element.area),
          lengthM: toDecimalTextOrNull(element.length_m),
          sourceHandle: element.source_handle,
          textHandles: element.text_handles,
          attrs: element.attrs,
        },
        row.kind,
      ),
    );
    const ids = elements.map((element) => element.id);
    // ADR-058: a cabinet drawn on two drawings of the site takes its work on one of them.
    const namesakes = await this.namesakes(projectId, row, elements);
    const recordedOn = [...ids, ...namesakes.keys()];
    const here = (featureId: string): string => namesakes.get(featureId) ?? featureId;
    const work = await this.work(projectId, recordedOn, here);
    return {
      serverTime: at.toISOString(),
      drawing: {
        drawingId: row.drawing_id,
        siteId: row.site_id,
        siteName: row.site_name,
        kind: row.kind,
        ordinal: row.ordinal,
      },
      revision: { id: row.revision_id, revNo: row.rev_no },
      crsEpsg: row.crs_epsg,
      elements,
      approved: await this.approved(projectId, stored),
      pending: await this.pending(projectId, ids),
      work,
      splitItems: await this.splitItems(
        projectId,
        work.map((line) => line.workOrderItemId),
      ),
      ticks: await this.ticks(projectId, recordedOn, here),
      numbers: await this.numbers(projectId, stored),
      layers: drawingLayersOf(row.rules),
    };
  }

  /** The numbers in force the client certificates gave to the boxes and رينج. */
  private async numbers(
    projectId: string,
    elements: readonly ElementRow[],
  ): Promise<DrawingStateSource['numbers']> {
    const ids = elements
      .filter(({ feature_type: type }) => type === 'box' || type === 'ring')
      .map((element) => element.feature_id);
    const rows = await rowsOf<{ feature_id: string; code: string }>(
      this.db,
      sql`SELECT f.id AS feature_id, n.code
          FROM features f, LATERAL (SELECT built_number(f.id) AS code) n
          WHERE f.project_id = ${projectId} AND f.id = ANY(${uuidArray(ids)})
            AND n.code IS NOT NULL
          ORDER BY f.id`,
    );
    return rows.map((row) => ({ featureId: row.feature_id, code: row.code }));
  }

  /**
   * The design as drawn (its changes come apart, so both can be shown), the elements added in the
   * As-Built, and what this revision no longer has although work is recorded on it.
   */
  private elements(projectId: string, row: DrawingRow): Promise<ElementRow[]> {
    const design = sql`df.feature_id, df.feature_type, 'design'::text AS origin,
      false AS pending_add, df.code, df.layer, ST_AsGeoJSON(df.geom, 3) AS geojson,
      ST_AsGeoJSON(df.drawn_area, 3) AS area, df.length_m::text AS length_m, df.source_handle,
      ARRAY(SELECT t.text_handle FROM text_links t
            WHERE t.revision_id = df.revision_id AND t.feature_id = df.feature_id
              AND t.status IN ('auto', 'confirmed') ORDER BY t.text_handle) AS text_handles,
      df.attrs`;
    return rowsOf<ElementRow>(
      this.db,
      sql`WITH current AS (
            SELECT ${design}, false AS removed
            FROM design_features df
            WHERE df.project_id = ${projectId} AND df.revision_id = ${row.revision_id}
          ), added AS (
            SELECT e.feature_id, e.feature_type, 'added'::text AS origin,
                   e.status = 'pending' AS pending_add, COALESCE(e.code, e.label) AS code,
                   COALESCE(e.layer, '') AS layer, ST_AsGeoJSON(e.geom, 3) AS geojson,
                   NULL::text AS area, e.length_m::text AS length_m, NULL::text AS source_handle,
                   ARRAY[]::text[] AS text_handles, COALESCE(e.attrs, '{}'::jsonb) AS attrs,
                   false AS removed
            FROM asbuilt_edits e
            JOIN design_revisions r ON r.project_id = e.project_id AND r.id = e.design_revision_id
            WHERE e.project_id = ${projectId} AND r.drawing_id = ${row.drawing_id}
              AND e.kind IN ('add_route', 'add_symbol') AND e.status <> 'rejected'
          ), removed AS (
            SELECT DISTINCT ON (df.feature_id) ${design}, true AS removed
            FROM design_features df
            JOIN design_revisions r ON r.project_id = df.project_id AND r.id = df.revision_id
            WHERE df.project_id = ${projectId} AND r.drawing_id = ${row.drawing_id}
              AND r.status = 'published'
              AND df.feature_id IN (
                SELECT u.feature_id FROM execution_updates u
                JOIN design_revisions ur
                  ON ur.project_id = u.project_id AND ur.id = u.design_revision_id
                WHERE u.project_id = ${projectId} AND ur.drawing_id = ${row.drawing_id}
                  AND u.status <> 'rejected' AND u.feature_id IS NOT NULL)
              AND NOT EXISTS (SELECT 1 FROM current c WHERE c.feature_id = df.feature_id)
            ORDER BY df.feature_id, r.rev_no DESC
          )
          SELECT * FROM current UNION ALL SELECT * FROM added UNION ALL SELECT * FROM removed
          ORDER BY feature_type, code NULLS LAST, feature_id`,
    );
  }

  /** Cabinets of the site's other drawings, by id, onto the cabinet of the same name here. */
  private async namesakes(
    projectId: string,
    row: DrawingRow,
    elements: readonly DrawingElement[],
  ): Promise<Map<string, string>> {
    const mine = new Map<string, string>();
    for (const element of elements) {
      if (element.type !== 'cabinet' || element.code === null) continue;
      const key = cabinetNameKey(element.code);
      if (key !== '' && !mine.has(key)) mine.set(key, element.id);
    }
    if (row.site_id === null || mine.size === 0) return new Map();
    const others = await rowsOf<{ feature_id: string; code: string }>(
      this.db,
      sql`SELECT DISTINCT ON (df.feature_id) df.feature_id, df.code
          FROM site_drawings d
          JOIN design_revisions r
            ON r.project_id = d.project_id AND r.drawing_id = d.id AND r.status = 'published'
          JOIN ${revisionElements(sql`r.id`)} df ON df.feature_type = 'cabinet'
          WHERE d.project_id = ${projectId} AND d.site_id = ${row.site_id}
            AND d.id <> ${row.drawing_id} AND df.code IS NOT NULL
          ORDER BY df.feature_id, r.rev_no DESC`,
    );
    return new Map(
      others.flatMap((other) => {
        const id = mine.get(cabinetNameKey(other.code));
        return id === undefined ? [] : [[other.feature_id, id] as const];
      }),
    );
  }

  private async approved(
    projectId: string,
    elements: readonly ElementRow[],
  ): Promise<AsBuiltFeatureState[]> {
    const drawn = new Map(elements.map((element) => [element.feature_id, element]));
    const rows = await rowsOf<Omit<StateRow, 'geojson'> & { geojson: string | null }>(
      this.db,
      sql`SELECT a.feature_id, a.feature_type, a.added, ST_AsGeoJSON(a.geom, 3) AS geojson,
                 a.length_m::text AS length_m, ${STATE_DATA_COLUMNS}
          FROM asbuilt_features a ${JOIN_ADD_EDIT}
          WHERE a.project_id = ${projectId} AND a.feature_id = ANY(${uuidArray([...drawn.keys()])})
          ORDER BY a.feature_id`,
    );
    return rows.flatMap((row) => {
      const element = drawn.get(row.feature_id);
      return element === undefined
        ? []
        : [
            mapState({
              ...row,
              geojson: row.geojson ?? element.geojson,
              length_m: row.length_m ?? (row.feature_type === 'route' ? element.length_m : null),
            }),
          ];
    });
  }

  private async pending(
    projectId: string,
    ids: readonly string[],
  ): Promise<DrawingStateSource['pending']> {
    const rows = await rowsOf<EditRow>(
      this.db,
      sql`SELECT ${EDIT_COLUMNS}
          FROM asbuilt_edits e JOIN users u ON u.id = e.user_id
          WHERE e.project_id = ${projectId} AND e.status = 'pending'
            AND e.feature_id = ANY(${uuidArray(ids)})
          ORDER BY e.sync_seq`,
    );
    return rows.map(mapEdit);
  }

  /** The works lines that count (not rejected), with the quantity, part and materials in force. */
  private async work(
    projectId: string,
    featureIds: readonly string[],
    here: (featureId: string) => string,
  ): Promise<RecordedWork[]> {
    const rows = await rowsOf<{
      update_id: string;
      line_no: number;
      feature_id: string;
      status: RecordedWork['status'];
      work_type: RecordedWork['workType'];
      work_order_item_id: string;
      contract_item_id: string | null;
      description: string;
      unit: string;
      quantity: string;
      dimensions: LineDimensions | null;
      part: unknown;
      scope: string | null;
      materials: MaterialJson[];
    }>(
      this.db,
      sql`SELECT u.id AS update_id, ls.line_no, u.feature_id, ls.status, u.work_type,
                 ls.work_order_item_id, i.contract_item_id, i.description, i.unit,
                 ls.quantity::text AS quantity, ls.part,
                 COALESCE(cl.scope_key, ls.own_scope_key) AS scope,
                 COALESCE(
                   (SELECT json_build_object('lengthM', c.length_m::text, 'widthM', c.width_m::text,
                                             'depthM', c.depth_m::text)
                    FROM execution_line_corrections c
                    WHERE c.update_id = ls.update_id AND c.line_no = ls.line_no
                      AND c.length_m IS NOT NULL
                    ORDER BY c.correction_no DESC LIMIT 1),
                   CASE WHEN l.length_m IS NOT NULL THEN json_build_object(
                     'lengthM', l.length_m::text, 'widthM', l.width_m::text,
                     'depthM', l.depth_m::text) END) AS dimensions,
                 ${LINE_MATERIALS_JSON} AS materials
          FROM execution_updates u
          JOIN execution_line_state ls ON ls.project_id = u.project_id AND ls.update_id = u.id
          JOIN execution_update_lines l ON l.update_id = ls.update_id AND l.line_no = ls.line_no
          JOIN work_order_items i
            ON i.project_id = ls.project_id AND i.id = ls.work_order_item_id
          LEFT JOIN contractor_lines cl
            ON cl.project_id = ls.project_id AND cl.id = ls.contractor_line_id
          WHERE u.project_id = ${projectId} AND u.feature_id = ANY(${uuidArray(featureIds)})
            AND ls.role = 'work' AND ls.status <> 'rejected'
          ORDER BY u.received_at, u.id, ls.line_no`,
    );
    const groups = await new DrizzleContractItemGroups(this.db).groupsOf(
      rows.flatMap((line) => (line.contract_item_id === null ? [] : [line.contract_item_id])),
    );
    return rows.map((line) => ({
      key: `${line.update_id}:${line.line_no}`,
      featureId: here(line.feature_id),
      workOrderItemId: line.work_order_item_id,
      status: line.status,
      unsent: false,
      workType: line.work_type,
      group: line.contract_item_id === null ? null : (groups.get(line.contract_item_id) ?? null),
      description: line.description,
      unit: line.unit,
      quantity: toDecimalText(line.quantity),
      dimensions:
        line.dimensions === null
          ? null
          : {
              lengthM: toDecimalText(line.dimensions.lengthM),
              widthM: toDecimalText(line.dimensions.widthM),
              depthM: toDecimalText(line.dimensions.depthM),
            },
      part: linePartOf(line.part),
      scope: line.scope,
      materials: installedMaterials(line.materials).map(
        ({ name, unit, quantity, kind, specs }) => ({ name, unit, quantity, kind, specs }),
      ),
    }));
  }

  /** ADR-083: the scopes that split each recorded work-order line. */
  private async splitItems(
    projectId: string,
    itemIds: readonly string[],
  ): Promise<DrawingStateSource['splitItems']> {
    const rows = await rowsOf<{ work_order_item_id: string; scopes: string[] }>(
      this.db,
      sql`SELECT cl.work_order_item_id, array_agg(DISTINCT cl.scope_key ORDER BY cl.scope_key) AS scopes
          FROM contractor_lines cl
          WHERE cl.project_id = ${projectId} AND cl.scope_key IS NOT NULL
            AND cl.work_order_item_id = ANY(${uuidArray([...new Set(itemIds)])})
          GROUP BY cl.work_order_item_id ORDER BY cl.work_order_item_id`,
    );
    return rows.map((row) => ({ workOrderItemId: row.work_order_item_id, scopes: row.scopes }));
  }

  /** The last «خلص» received for each element and stage. */
  private async ticks(
    projectId: string,
    featureIds: readonly string[],
    here: (featureId: string) => string,
  ): Promise<DrawingStateSource['ticks']> {
    const rows = await rowsOf<{
      feature_id: string;
      stage: DrawingStateSource['ticks'][number]['stage'];
      finished: boolean;
      shared_dig: boolean;
      by_name: string;
      received_at: Date;
      sync_seq: string;
    }>(
      this.db,
      sql`SELECT DISTINCT ON (t.feature_id, t.stage) t.feature_id, t.stage, t.finished,
                 t.shared_dig, u.display_name AS by_name, t.received_at, t.sync_seq::text AS sync_seq
          FROM element_stage_states t JOIN users u ON u.id = t.user_id
          WHERE t.project_id = ${projectId} AND t.feature_id = ANY(${uuidArray(featureIds)})
          ORDER BY t.feature_id, t.stage, t.sync_seq DESC`,
    );
    // A shared cabinet may have been ticked on both drawings: the last one counts.
    const last = new Map<string, (typeof rows)[number]>();
    for (const row of rows) {
      const key = `${here(row.feature_id)}:${row.stage}`;
      const known = last.get(key);
      if (known === undefined || BigInt(known.sync_seq) < BigInt(row.sync_seq)) last.set(key, row);
    }
    return [...last.values()].map((row) => ({
      featureId: here(row.feature_id),
      stage: row.stage,
      finished: row.finished,
      sharedDig: row.shared_dig,
      byName: row.by_name,
      at: iso(row.received_at),
    }));
  }
}

/** Written by this API; a part it cannot read is no part. */
export const linePartOf = (value: unknown): LinePart | null =>
  LinePartSchema.nullable()
    .catch(null)
    .parse(value ?? null);
