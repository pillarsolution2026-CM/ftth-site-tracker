import {
  CadCurveEntityTypeSchema,
  type CadCurveListQuery,
  type CadCurvePage,
  type CadInsert,
  type CadInsertListQuery,
  type CadInsertPage,
  type CadOutlierList,
  type CadLayer,
  type CadText,
  type CadTextListQuery,
  type CadTextPage,
} from '@ftth/shared';
import { and, asc, count, eq, ilike, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import type { DbHandle } from '../../../db/db.module.js';
import {
  cadCurves,
  cadFileCorrections,
  cadInserts,
  cadLayers,
  cadTexts,
} from '../../../db/schema.js';
import type { CadExtractionQueries } from '../domain/cad-file.repository.js';

/** `%`, `_` and `\` in user input must match themselves in ILIKE. */
const escapeLike = (text: string): string => text.replace(/[\\%_]/g, (char) => `\\${char}`);

const point = (column: AnyColumn) => ({
  x: sql<number>`ST_X(${column})`,
  y: sql<number>`ST_Y(${column})`,
  z: sql<number>`ST_Z(${column})`,
});

/**
 * Reads the tables the CAD worker fills (the API never writes them). Geometry leaves the database
 * only as numbers extracted with ST_*; drawing coordinates, SRID 0.
 */
export class DrizzleCadExtractionQueries implements CadExtractionQueries {
  constructor(private readonly db: DbHandle) {}

  async layers(projectId: string, cadFileId: string): Promise<CadLayer[]> {
    const rows = await this.db
      .select()
      .from(cadLayers)
      .where(and(eq(cadLayers.projectId, projectId), eq(cadLayers.cadFileId, cadFileId)))
      .orderBy(asc(cadLayers.name));
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      aciColor: row.aciColor,
      trueColor: row.trueColor,
      linetype: row.linetype,
      isOn: row.isOn,
      isFrozen: row.isFrozen,
      isLocked: row.isLocked,
      entityCounts: row.entityCounts,
      entityTotal: row.entityTotal,
    }));
  }

  async inserts(
    projectId: string,
    cadFileId: string,
    query: CadInsertListQuery,
  ): Promise<CadInsertPage> {
    const conditions: SQL[] = [
      eq(cadInserts.projectId, projectId),
      eq(cadInserts.cadFileId, cadFileId),
    ];
    if (query.layer) conditions.push(eq(cadInserts.layer, query.layer));
    if (query.blockName) conditions.push(eq(cadInserts.blockName, query.blockName));
    const where = and(...conditions);

    const rows = await this.db
      .select({ row: cadInserts, ...point(cadInserts.position) })
      .from(cadInserts)
      .where(where)
      .orderBy(asc(cadInserts.layer), asc(cadInserts.handle))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize);
    const items: CadInsert[] = rows.map(({ row, x, y, z }) => ({
      id: row.id,
      handle: row.handle,
      layer: row.layer,
      blockName: row.blockName,
      position: { x, y, z },
      rotation: row.rotation,
      scale: { x: row.scaleX, y: row.scaleY, z: row.scaleZ },
      aciColor: row.aciColor,
      attributes: row.attributes,
    }));
    return {
      items,
      page: query.page,
      pageSize: query.pageSize,
      total: await this.total(cadInserts, where),
    };
  }

  async texts(projectId: string, cadFileId: string, query: CadTextListQuery): Promise<CadTextPage> {
    const conditions: SQL[] = [
      eq(cadTexts.projectId, projectId),
      eq(cadTexts.cadFileId, cadFileId),
    ];
    if (query.layer) conditions.push(eq(cadTexts.layer, query.layer));
    if (query.kind) conditions.push(eq(cadTexts.kind, query.kind));
    if (query.readable !== undefined) conditions.push(eq(cadTexts.readable, query.readable));
    if (query.q) conditions.push(ilike(cadTexts.text, `%${escapeLike(query.q)}%`));
    const where = and(...conditions);

    const rows = await this.db
      .select({ row: cadTexts, ...point(cadTexts.position) })
      .from(cadTexts)
      .where(where)
      .orderBy(asc(cadTexts.layer), asc(cadTexts.handle))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize);
    const items: CadText[] = rows.map(({ row, x, y, z }) => ({
      id: row.id,
      handle: row.handle,
      kind: row.kind,
      layer: row.layer,
      position: { x, y, z },
      height: row.height,
      rotation: row.rotation,
      rawText: row.rawText,
      text: row.text,
      readable: row.readable,
      style: row.style,
      font: row.font,
      aciColor: row.aciColor,
    }));
    return {
      items,
      page: query.page,
      pageSize: query.pageSize,
      total: await this.total(cadTexts, where),
    };
  }

  async curves(
    projectId: string,
    cadFileId: string,
    query: CadCurveListQuery,
  ): Promise<CadCurvePage> {
    const conditions: SQL[] = [
      eq(cadCurves.projectId, projectId),
      eq(cadCurves.cadFileId, cadFileId),
    ];
    if (query.layer) conditions.push(eq(cadCurves.layer, query.layer));
    if (query.entityType) conditions.push(eq(cadCurves.entityType, query.entityType));
    const where = and(...conditions);

    const rows = await this.db
      .select({
        row: cadCurves,
        minX: sql<number>`ST_XMin(${cadCurves.geom})`,
        minY: sql<number>`ST_YMin(${cadCurves.geom})`,
        maxX: sql<number>`ST_XMax(${cadCurves.geom})`,
        maxY: sql<number>`ST_YMax(${cadCurves.geom})`,
      })
      .from(cadCurves)
      .where(where)
      .orderBy(asc(cadCurves.layer), asc(cadCurves.handle))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize);
    const items = rows.map(({ row, minX, minY, maxX, maxY }) => ({
      id: row.id,
      handle: row.handle,
      entityType: CadCurveEntityTypeSchema.parse(row.entityType),
      layer: row.layer,
      vertexCount: row.vertexCount ?? 2,
      isClosed: row.isClosed,
      length: row.length ?? 0,
      bbox: { minX, minY, maxX, maxY },
      approximated: row.flattenTolerance !== null,
      aciColor: row.aciColor,
    }));
    return {
      items,
      page: query.page,
      pageSize: query.pageSize,
      total: await this.total(cadCurves, where),
    };
  }

  /**
   * Items that break a build: the main area is around the median of every item's reference point
   * (an insert's drawn centre, ADR-032), radius max(1000, 10 × the median distance to it), so a
   * handful of strays cannot stretch it. `stray`: the item lies outside it; `far_base`: an insert
   * draws inside it but its base point lies outside. Items erased on the page are left out.
   */
  async outliers(projectId: string, cadFileId: string): Promise<CadOutlierList> {
    const result = await this.db.execute<{
      kind: 'far_base' | 'stray' | 'area';
      entity: 'insert' | 'curve' | 'text';
      handle: string;
      layer: string;
      block_name: string | null;
      x: number;
      y: number;
      far_x: number;
      far_y: number;
      distance: number;
    }>(sql`
      WITH erased AS (
        SELECT correction->>'handle' AS handle FROM ${cadFileCorrections}
         WHERE project_id = ${projectId} AND cad_file_id = ${cadFileId}
           AND withdrawn_at IS NULL AND correction->>'kind' = 'erase_item'
           AND correction->>'handle' IS NOT NULL
      ),
      raw AS (
        SELECT 'insert' AS entity, handle, layer, block_name, COALESCE(centre, position) AS at,
               COALESCE(centre, position) AS geom, position AS base
          FROM ${cadInserts} WHERE project_id = ${projectId} AND cad_file_id = ${cadFileId}
        UNION ALL
        SELECT 'curve', handle, layer, NULL, ST_Centroid(ST_Envelope(geom)), geom, NULL
          FROM ${cadCurves} WHERE project_id = ${projectId} AND cad_file_id = ${cadFileId}
        UNION ALL
        SELECT 'text', handle, layer, NULL, position, position, NULL
          FROM ${cadTexts} WHERE project_id = ${projectId} AND cad_file_id = ${cadFileId}
      ),
      -- Items erased on the page (the owner's «تجاهل وكمّل») are gone: asked about once.
      items AS (SELECT * FROM raw WHERE handle NOT IN (SELECT handle FROM erased)),
      mid AS (
        SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY ST_X(at)) AS mx,
               percentile_cont(0.5) WITHIN GROUP (ORDER BY ST_Y(at)) AS my FROM items
      ),
      d AS (
        SELECT i.*, sqrt(power(ST_X(i.at) - m.mx, 2) + power(ST_Y(i.at) - m.my, 2)) AS dist,
               CASE WHEN i.base IS NULL THEN NULL
                    ELSE sqrt(power(ST_X(i.base) - m.mx, 2) + power(ST_Y(i.base) - m.my, 2)) END
                 AS base_dist
          FROM items i, mid m
      ),
      lim AS (
        SELECT GREATEST(1000, 10 * percentile_cont(0.5) WITHIN GROUP (ORDER BY dist)) AS r FROM d
      ),
      area AS (
        SELECT ST_SetSRID(ST_Extent(d.geom)::geometry, 0) AS box FROM d, lim WHERE d.dist <= lim.r
      ),
      found AS (
        SELECT 'stray' AS kind, d.entity, d.handle, d.layer, d.block_name, ST_X(d.at) AS x,
               ST_Y(d.at) AS y, ST_X(ST_ClosestPoint(a.box, d.at)) AS far_x,
               ST_Y(ST_ClosestPoint(a.box, d.at)) AS far_y,
               ST_Distance(ST_Force2D(d.geom), a.box) AS distance
          FROM d, lim, area a WHERE d.dist > lim.r AND a.box IS NOT NULL
        UNION ALL
        SELECT 'far_base', d.entity, d.handle, d.layer, d.block_name, ST_X(d.at), ST_Y(d.at),
               ST_X(d.base), ST_Y(d.base), ST_Distance(ST_Force2D(d.base), ST_Force2D(d.at))
          FROM d, lim WHERE d.dist <= lim.r AND d.base_dist > lim.r
      )
      SELECT * FROM (SELECT * FROM found ORDER BY kind, layer, handle LIMIT 500) f
      UNION ALL
      SELECT 'area', 'curve', '', '', NULL, ST_XMin(box), ST_YMin(box), ST_XMax(box), ST_YMax(box), 0
        FROM area WHERE box IS NOT NULL
    `);
    const rows = result.rows.map((row) => ({
      ...row,
      x: Number(row.x),
      y: Number(row.y),
      far_x: Number(row.far_x),
      far_y: Number(row.far_y),
      distance: Number(row.distance),
    }));
    const area = rows.find((row) => row.kind === 'area');
    return {
      items: rows
        .filter((row) => row.kind !== 'area')
        .map((row) => ({
          kind: row.kind as 'far_base' | 'stray',
          entity: row.entity,
          handle: row.handle,
          layer: row.layer,
          blockName: row.block_name,
          x: row.x,
          y: row.y,
          farX: row.far_x,
          farY: row.far_y,
          distance: row.distance,
        })),
      mainArea: area ? { minX: area.x, minY: area.y, maxX: area.far_x, maxY: area.far_y } : null,
    };
  }

  private async total(
    table: typeof cadInserts | typeof cadTexts | typeof cadCurves,
    where: SQL | undefined,
  ): Promise<number> {
    const [row] = await this.db.select({ value: count() }).from(table).where(where);
    return row?.value ?? 0;
  }
}
