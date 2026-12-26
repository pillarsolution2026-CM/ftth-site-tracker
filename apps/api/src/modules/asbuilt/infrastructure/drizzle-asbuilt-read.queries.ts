import type {
  AsBuiltEdit,
  AsBuiltEditDetail,
  AsBuiltEditListQuery,
  AsBuiltEditListResponse,
  AsBuiltFeatureState,
  AsBuiltLengthsResponse,
  AsBuiltRouteLength,
  AsBuiltStateResponse,
  AsBuiltSupport,
} from '@ftth/shared';
import { sql } from 'drizzle-orm';
import { toDecimalText, toDecimalTextOrNull } from '../../../common/decimal-text.js';
import type { DbHandle } from '../../../db/db.module.js';
import { rowsOf, uuidArray } from '../../../db/sql.js';
import type {
  AsBuiltEditFeed,
  AsBuiltLengthsPort,
  AsBuiltReadQueries,
  AsBuiltScope,
  AsBuiltStateReader,
} from '../application/ports.js';
import { isBaseCurrent } from '../domain/review.js';
import {
  approvedVersionsOf,
  EDIT_COLUMNS,
  editReadScope,
  inReach,
  mapEdit,
  mapState,
  parseGeometry,
  stateScope,
  type DrawingReach,
  type EditRow,
  type StateRow,
  stateQuery,
} from './asbuilt-sql.js';

/** Every query is bound to `project_id` and to the caller's scope. */
export class DrizzleAsBuiltReadQueries
  implements AsBuiltReadQueries, AsBuiltEditFeed, AsBuiltStateReader, AsBuiltLengthsPort
{
  constructor(private readonly db: DbHandle) {}

  /** The latest published revision of every drawing in reach, the one published last first. */
  private async latestRevisionIds(projectId: string, reach: DrawingReach): Promise<string[]> {
    const rows = await rowsOf<{ id: string }>(
      this.db,
      sql`SELECT id FROM (
            SELECT DISTINCT ON (drawing_id) id, published_at, rev_no FROM design_revisions
            WHERE project_id = ${projectId} AND status = 'published'
              AND ${reach === 'all' ? sql`true` : sql`drawing_kind = 'general'`}
            ORDER BY drawing_id, rev_no DESC) latest
          ORDER BY published_at DESC, rev_no DESC, id`,
    );
    return rows.map((row) => row.id);
  }

  async listEdits(
    projectId: string,
    scope: AsBuiltScope,
    query: AsBuiltEditListQuery,
  ): Promise<AsBuiltEditListResponse> {
    const filter = sql`e.project_id = ${projectId}
      AND ${query.status ? sql`e.status = ${query.status}` : sql`true`}
      AND ${query.featureId ? sql`e.feature_id = ${query.featureId}` : sql`true`}
      AND ${editReadScope(projectId, scope)}`;
    const [count] = await rowsOf<{ total: string }>(
      this.db,
      sql`SELECT count(*)::text AS total FROM asbuilt_edits e WHERE ${filter}`,
    );
    const rows = await rowsOf<EditRow>(
      this.db,
      sql`SELECT ${EDIT_COLUMNS}
          FROM asbuilt_edits e JOIN users u ON u.id = e.user_id
          WHERE ${filter}
          ORDER BY e.received_at DESC, e.sync_seq DESC
          LIMIT ${query.limit} OFFSET ${query.offset}`,
    );
    return { items: rows.map(mapEdit), total: Number(count?.total ?? 0) };
  }

  async detail(
    projectId: string,
    scope: AsBuiltScope,
    editId: string,
  ): Promise<AsBuiltEditDetail | null> {
    const [row] = await rowsOf<EditRow>(
      this.db,
      sql`SELECT ${EDIT_COLUMNS}
          FROM asbuilt_edits e JOIN users u ON u.id = e.user_id
          WHERE e.project_id = ${projectId} AND e.id = ${editId}
            AND ${editReadScope(projectId, scope)}`,
    );
    if (!row) return null;
    const edit = mapEdit(row);

    const [revision] = await rowsOf<{ crs_epsg: number }>(
      this.db,
      sql`SELECT crs_epsg FROM design_revisions
          WHERE project_id = ${projectId} AND id = ${edit.designRevisionId}`,
    );
    const [designRow] = await rowsOf<{
      code: string | null;
      layer: string;
      geojson: string;
      length_m: string | null;
    }>(
      this.db,
      sql`SELECT df.code, df.layer, ST_AsGeoJSON(df.geom, 3) AS geojson, df.length_m::text AS length_m
          FROM design_features df
          WHERE df.project_id = ${projectId} AND df.revision_id = ${edit.designRevisionId}
            AND df.feature_id = ${edit.featureId}`,
    );

    const latest = await this.latestRevisionIds(projectId, 'all');
    const [stateRow] = await rowsOf<StateRow>(
      this.db,
      stateQuery(projectId, latest, { kind: 'project' }, { featureId: edit.featureId }),
    );
    const current = await approvedVersionsOf(this.db, projectId, edit.featureId);

    return {
      edit,
      crsEpsg: revision?.crs_epsg ?? 0,
      design: designRow
        ? {
            revisionId: edit.designRevisionId,
            code: designRow.code,
            layer: designRow.layer,
            geometry: parseGeometry(designRow.geojson),
            lengthM: toDecimalTextOrNull(designRow.length_m),
          }
        : null,
      current: stateRow ? mapState(stateRow) : null,
      approvable: edit.status === 'pending' && isBaseCurrent(edit.kind, edit.baseVersion, current),
    };
  }

  async state(projectId: string, scope: AsBuiltScope): Promise<AsBuiltStateResponse | null> {
    const [project] = await rowsOf<{ crs_epsg: number }>(
      this.db,
      sql`SELECT crs_epsg FROM projects WHERE id = ${projectId}`,
    );
    if (!project) return null;
    const revisionIds = await this.latestRevisionIds(projectId, 'general');
    return {
      revisionId: revisionIds[0] ?? null,
      revisionIds,
      crsEpsg: project.crs_epsg,
      features: await this.stateInScope(projectId, scope, 'all'),
    };
  }

  async stateInScope(
    projectId: string,
    scope: AsBuiltScope,
    reach: DrawingReach,
  ): Promise<AsBuiltFeatureState[]> {
    const latest = await this.latestRevisionIds(projectId, reach);
    const rows = await rowsOf<StateRow>(this.db, stateQuery(projectId, latest, scope, { reach }));
    return rows.map(mapState);
  }

  async editsAfter(
    projectId: string,
    scope: AsBuiltScope,
    cursor: string,
    limit: number,
    support: AsBuiltSupport,
  ): Promise<{ seq: string; edit: AsBuiltEdit }[]> {
    // ADR-097: a phone built before it knows the shape tools on General drawings only.
    const readable =
      support === '2'
        ? sql`true`
        : sql`e.kind NOT IN ('cancel', 'restore', 'convert', 'change')
              AND ${inReach('e', 'general')}`;
    const rows = await rowsOf<EditRow>(
      this.db,
      sql`SELECT ${EDIT_COLUMNS}
          FROM asbuilt_edits e JOIN users u ON u.id = e.user_id
          WHERE e.project_id = ${projectId} AND e.sync_seq > ${cursor}::bigint
            AND ${editReadScope(projectId, scope)} AND ${readable}
          ORDER BY e.sync_seq
          LIMIT ${limit}`,
    );
    return rows.map((row) => ({ seq: row.sync_seq, edit: mapEdit(row) }));
  }

  async routeLengths(
    projectId: string,
    scope: AsBuiltScope = { kind: 'project' },
  ): Promise<AsBuiltLengthsResponse> {
    const revisionIds = await this.latestRevisionIds(projectId, 'general');
    if (revisionIds.length === 0) return { revisionId: null, revisionIds: [], routes: [] };
    const rows = await rowsOf<{
      feature_id: string;
      code: string | null;
      added: boolean;
      design_length_m: string | null;
      length_m: string;
      has_asbuilt: boolean;
      geometry_version: number;
    }>(
      this.db,
      sql`
        SELECT df.feature_id, df.code, false AS added, df.length_m::text AS design_length_m,
               COALESCE(a.length_m, df.length_m)::text AS length_m,
               (a.geom IS NOT NULL) AS has_asbuilt,
               COALESCE(a.geometry_version, 0) AS geometry_version
        FROM design_features df
        LEFT JOIN asbuilt_features a
          ON a.project_id = df.project_id AND a.feature_id = df.feature_id
        WHERE df.project_id = ${projectId} AND df.revision_id = ANY(${uuidArray(revisionIds)})
          AND df.feature_type = 'route' AND a.cancelled IS NOT TRUE
          AND ${stateScope(scope, 'df')}
        UNION ALL
        SELECT a.feature_id, NULL, true, NULL, a.length_m::text, true, a.geometry_version
        FROM asbuilt_features a
        LEFT JOIN design_features df ON false
        WHERE a.project_id = ${projectId} AND a.added AND a.feature_type = 'route'
          AND NOT a.cancelled AND ${inReach('a', 'general')}
          AND ${stateScope(scope)}
        ORDER BY 2 NULLS LAST, 1`,
    );
    const routes: AsBuiltRouteLength[] = rows.map((row) => ({
      featureId: row.feature_id,
      code: row.code,
      added: row.added,
      designLengthM: toDecimalTextOrNull(row.design_length_m),
      lengthM: toDecimalText(row.length_m),
      source: row.has_asbuilt ? 'asbuilt' : 'design',
      geometryVersion: row.geometry_version,
    }));
    return { revisionId: revisionIds[0] ?? null, revisionIds, routes };
  }
}
